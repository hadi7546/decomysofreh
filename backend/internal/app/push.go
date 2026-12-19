package app

// Web Push for the sofreh owner: when a guest places an item, every
// browser the owner opted in on gets a notification. The payload never
// carries the letter (it is sealed to the owner key anyway) and carries
// the guest display name only when names are public on that sofreh.
//
// Implemented with the standard library only: VAPID (RFC 8292, ES256
// JWT) plus aes128gcm payload encryption (RFC 8291).
//
// VAPID keys come from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (base64url,
// raw P-256 point and scalar) when set; otherwise a pair is generated
// once and kept in the settings table so subscriptions survive deploys.

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"
)

var b64uEnc = base64.RawURLEncoding

// ── VAPID keys ──────────────────────────────────────────────────────

var (
	vapidOnce sync.Once
	vapidPriv *ecdsa.PrivateKey
	vapidPub  []byte // uncompressed P-256 point, 65 bytes
)

func vapidKeys() (*ecdsa.PrivateKey, []byte) {
	vapidOnce.Do(func() {
		if pub, err1 := b64uEnc.DecodeString(os.Getenv("VAPID_PUBLIC_KEY")); err1 == nil && len(pub) == 65 {
			if priv, err2 := b64uEnc.DecodeString(os.Getenv("VAPID_PRIVATE_KEY")); err2 == nil && len(priv) == 32 {
				x, y := elliptic.Unmarshal(elliptic.P256(), pub)
				if x != nil {
					vapidPriv = &ecdsa.PrivateKey{
						PublicKey: ecdsa.PublicKey{Curve: elliptic.P256(), X: x, Y: y},
						D:         new(big.Int).SetBytes(priv),
					}
					vapidPub = pub
					return
				}
			}
		}
		// Stored pair from a previous boot.
		var pubS, privS string
		_ = sqldb.QueryRow("SELECT value FROM settings WHERE key='vapid_public'").Scan(&pubS)
		_ = sqldb.QueryRow("SELECT value FROM settings WHERE key='vapid_private'").Scan(&privS)
		if pub, err1 := b64uEnc.DecodeString(pubS); err1 == nil && len(pub) == 65 {
			if priv, err2 := b64uEnc.DecodeString(privS); err2 == nil && len(priv) == 32 {
				if x, y := elliptic.Unmarshal(elliptic.P256(), pub); x != nil {
					vapidPriv = &ecdsa.PrivateKey{
						PublicKey: ecdsa.PublicKey{Curve: elliptic.P256(), X: x, Y: y},
						D:         new(big.Int).SetBytes(priv),
					}
					vapidPub = pub
					return
				}
			}
		}
		key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		if err != nil {
			log.Printf("[push] vapid keygen: %v", err)
			return
		}
		vapidPriv = key
		vapidPub = elliptic.Marshal(elliptic.P256(), key.X, key.Y)
		d := make([]byte, 32)
		key.D.FillBytes(d)
		_, _ = sqldb.Exec("INSERT OR REPLACE INTO settings (key, value) VALUES ('vapid_public', ?), ('vapid_private', ?)",
			b64uEnc.EncodeToString(vapidPub), b64uEnc.EncodeToString(d))
	})
	return vapidPriv, vapidPub
}

// vapidJWT signs the RFC 8292 token for one push service origin.
func vapidJWT(priv *ecdsa.PrivateKey, audience string) (string, error) {
	header := b64uEnc.EncodeToString([]byte(`{"typ":"JWT","alg":"ES256"}`))
	claims, _ := json.Marshal(map[string]any{
		"aud": audience,
		"exp": time.Now().Add(12 * time.Hour).Unix(),
		"sub": "mailto:support@decomysofreh.ir",
	})
	signing := header + "." + b64uEnc.EncodeToString(claims)
	digest := sha256.Sum256([]byte(signing))
	r, s, err := ecdsa.Sign(rand.Reader, priv, digest[:])
	if err != nil {
		return "", err
	}
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	return signing + "." + b64uEnc.EncodeToString(sig), nil
}

// ── RFC 8291 aes128gcm payload encryption ──────────────────────────

// encryptPushPayload seals payload for a subscription (p256dh public
// point + auth secret, both base64url as the browser reports them).
func encryptPushPayload(payload []byte, p256dhB64, authB64 string) ([]byte, error) {
	uaPubBytes, err := b64uEnc.DecodeString(p256dhB64)
	if err != nil || len(uaPubBytes) != 65 {
		return nil, fmt.Errorf("bad p256dh")
	}
	authSecret, err := b64uEnc.DecodeString(authB64)
	if err != nil || len(authSecret) < 16 {
		return nil, fmt.Errorf("bad auth")
	}
	curve := ecdh.P256()
	uaPub, err := curve.NewPublicKey(uaPubBytes)
	if err != nil {
		return nil, err
	}
	asPriv, err := curve.GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	shared, err := asPriv.ECDH(uaPub)
	if err != nil {
		return nil, err
	}
	asPub := asPriv.PublicKey().Bytes()

	// IKM = HKDF(auth_secret, shared, "WebPush: info" || ua_pub || as_pub)
	info := append([]byte("WebPush: info\x00"), uaPubBytes...)
	info = append(info, asPub...)
	ikm, err := hkdf.Key(sha256.New, shared, authSecret, string(info), 32)
	if err != nil {
		return nil, err
	}
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return nil, err
	}
	cek, err := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: aes128gcm\x00", 16)
	if err != nil {
		return nil, err
	}
	nonce, err := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: nonce\x00", 12)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(cek)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	// Single record: plaintext || 0x02 (final-record padding delimiter).
	plain := append(append([]byte{}, payload...), 0x02)
	sealed := gcm.Seal(nil, nonce, plain, nil)

	// Header: salt(16) || rs(4) || idlen(1) || keyid(as_pub)
	out := append([]byte{}, salt...)
	var rs [4]byte
	binary.BigEndian.PutUint32(rs[:], 4096)
	out = append(out, rs[:]...)
	out = append(out, byte(len(asPub)))
	out = append(out, asPub...)
	out = append(out, sealed...)
	return out, nil
}

// ── subscriptions ───────────────────────────────────────────────────

type pushSub struct {
	endpoint string
	p256dh   string
	auth     string
}

const maxPushSubsPerSofreh = 10

func validPushEndpoint(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Host == "" || len(raw) > 2048 {
		return false
	}
	host := u.Hostname()
	if host == "localhost" {
		return false
	}
	if ip := net.ParseIP(host); ip != nil && (ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast()) {
		return false
	}
	return true
}

// handleOwnerPush: GET returns the VAPID public key; POST stores a
// subscription for this sofreh; DELETE removes one. Owner session only.
func handleOwnerPush(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if getSofreh(id) == nil || !hasGroupSession(id, readCookie(r, ownerCookie)) {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 401, map[string]string{"error": "وارد نشده‌ای."})
		return
	}
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	w.Header().Set("Cache-Control", "no-store")
	if r.Method == http.MethodGet {
		_, pub := vapidKeys()
		writeJSON(w, 200, map[string]any{"publicKey": b64uEnc.EncodeToString(pub)})
		return
	}
	if rateLimited(r, "owner-push", 60, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	v, tooLarge, ok := readJSONValue(r, maxJSONBody)
	if !ok {
		if tooLarge {
			bad(w, "پیام خیلی بلنده.", 413)
		} else {
			bad(w, "درخواست نامعتبره.", 400)
		}
		return
	}
	b, isObj := jsonObject(v)
	endpoint, _ := b["endpoint"].(string)
	if !isObj || !validPushEndpoint(endpoint) {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	if r.Method == http.MethodDelete {
		_, _ = sqldb.Exec("DELETE FROM push_subscription WHERE endpoint = ? AND group_id = ?", endpoint, groupID)
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	keys, _ := b["keys"].(map[string]any)
	p256dh, _ := keys["p256dh"].(string)
	auth, _ := keys["auth"].(string)
	if pub, err := b64uEnc.DecodeString(p256dh); err != nil || len(pub) != 65 {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	if sec, err := b64uEnc.DecodeString(auth); err != nil || len(sec) < 16 || len(sec) > 64 {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	var count int
	_ = sqldb.QueryRow("SELECT count(*) FROM push_subscription WHERE group_id = ? AND endpoint != ?", groupID, endpoint).Scan(&count)
	if count >= maxPushSubsPerSofreh {
		bad(w, "روی دستگاه‌های زیادی اعلان روشنه.", 409)
		return
	}
	_, err := sqldb.Exec(`INSERT INTO push_subscription (endpoint, group_id, p256dh, auth, created_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(endpoint) DO UPDATE SET group_id = excluded.group_id, p256dh = excluded.p256dh, auth = excluded.auth`,
		endpoint, groupID, p256dh, auth, nowMs())
	if err != nil {
		bad(w, "ثبت نشد، دوباره امتحان کن.", 500)
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// ── sending ─────────────────────────────────────────────────────────

// pushPayloadText builds the notification. No letter content ever; the
// guest name only when names are public on the sofreh.
func pushPayloadText(guest string, hideNames bool, sofrehID string) []byte {
	body := "یه چیدنی تازه روی سفره‌ات نشست."
	if !hideNames && strings.TrimSpace(guest) != "" {
		body = guest + " یه چیدنی روی سفره‌ات گذاشت."
	}
	payload, _ := json.Marshal(map[string]string{
		"title": "سفره‌مو بچین",
		"body":  body,
		"url":   "/s/" + sofrehID + "/owner",
	})
	return payload
}

var pushHTTP = &http.Client{Timeout: 10 * time.Second}

// sendPush delivers one payload to one subscription; dead subscriptions
// (404/410 from the push service) are removed.
func sendPush(sub pushSub, payload []byte) {
	priv, pub := vapidKeys()
	if priv == nil {
		return
	}
	u, err := url.Parse(sub.endpoint)
	if err != nil {
		return
	}
	body, err := encryptPushPayload(payload, sub.p256dh, sub.auth)
	if err != nil {
		return
	}
	jwt, err := vapidJWT(priv, u.Scheme+"://"+u.Host)
	if err != nil {
		return
	}
	req, err := http.NewRequest(http.MethodPost, sub.endpoint, strings.NewReader(string(body)))
	if err != nil {
		return
	}
	req.Header.Set("Authorization", "vapid t="+jwt+", k="+b64uEnc.EncodeToString(pub))
	req.Header.Set("Content-Encoding", "aes128gcm")
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("TTL", "86400")
	req.Header.Set("Urgency", "normal")
	resp, err := pushHTTP.Do(req)
	if err != nil {
		log.Printf("[push] send: %v", err)
		return
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone {
		_, _ = sqldb.Exec("DELETE FROM push_subscription WHERE endpoint = ?", sub.endpoint)
	}
}

// notifyOwnerPush fans a placement notification out to the owner's
// subscribed browsers. Fire-and-forget from the placement handler.
func notifyOwnerPush(groupID, guest string, hideNames bool, sofrehID string) {
	rows, err := sqldb.Query("SELECT endpoint, p256dh, auth FROM push_subscription WHERE group_id = ?", groupID)
	if err != nil {
		return
	}
	var subs []pushSub
	for rows.Next() {
		var s pushSub
		if rows.Scan(&s.endpoint, &s.p256dh, &s.auth) == nil {
			subs = append(subs, s)
		}
	}
	rows.Close()
	if len(subs) == 0 {
		return
	}
	payload := pushPayloadText(guest, hideNames, sofrehID)
	for _, s := range subs {
		go sendPush(s, payload)
	}
}
