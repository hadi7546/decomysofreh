package app

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"regexp"
	"strings"

	"crypto/sha256"
	"golang.org/x/crypto/hkdf"
)

// base64url without padding, like e2e.ts b64u
func b64u(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func unb64u(s string) ([]byte, error) { return base64.RawURLEncoding.DecodeString(s) }

var b64uRe = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)

func isB64u(v any, min, max int) bool {
	s, ok := v.(string)
	if !ok || len(s) < min || len(s) > max {
		return false
	}
	return b64uRe.MatchString(s)
}

type Sealed struct {
	Epk string `json:"epk"`
	Iv  string `json:"iv"`
	Ct  string `json:"ct"`
}

func isSealed(v any) (Sealed, bool) {
	m, ok := v.(map[string]any)
	if !ok {
		return Sealed{}, false
	}
	s := Sealed{
		Epk: strVal(m["epk"]),
		Iv:  strVal(m["iv"]),
		Ct:  strVal(m["ct"]),
	}
	if !isB64u(s.Epk, 87, 87) || !isB64u(s.Iv, 16, 16) || !isB64u(s.Ct, 22, 110000) {
		return Sealed{}, false
	}
	return s, true
}

// AudioEnc is the sealed-voice-note metadata stored in item.audio_enc:
// ephemeral ECDH pubkey + IV (b64url) and the plaintext mime type. The
// sealed bytes themselves live in DATA_DIR/audio/<32hex>.
type AudioEnc struct {
	Epk  string `json:"epk"`
	Iv   string `json:"iv"`
	Mime string `json:"mime"`
}

// isAudioEnc mirrors e2e.ts: epk 87, iv 16 (both b64url), mime a string
// starting "audio/" of at most 100 chars.
func isAudioEnc(v any) (AudioEnc, bool) {
	m, ok := v.(map[string]any)
	if !ok {
		return AudioEnc{}, false
	}
	a := AudioEnc{
		Epk:  strVal(m["epk"]),
		Iv:   strVal(m["iv"]),
		Mime: strVal(m["mime"]),
	}
	if !isB64u(a.Epk, 87, 87) || !isB64u(a.Iv, 16, 16) ||
		!strings.HasPrefix(a.Mime, "audio/") || len(a.Mime) > 100 {
		return AudioEnc{}, false
	}
	return a, true
}

// VideoEnc is the sealed-video-note metadata stored in item.video_enc:
// ephemeral ECDH pubkey + IV (b64url) and the plaintext mime type. The
// sealed bytes themselves live in DATA_DIR/video/<32hex>.
type VideoEnc struct {
	Epk  string `json:"epk"`
	Iv   string `json:"iv"`
	Mime string `json:"mime"`
}

// isVideoEnc mirrors e2e.ts: epk 87, iv 16 (both b64url), mime a string
// starting "video/" of at most 100 chars.
func isVideoEnc(v any) (VideoEnc, bool) {
	m, ok := v.(map[string]any)
	if !ok {
		return VideoEnc{}, false
	}
	a := VideoEnc{
		Epk:  strVal(m["epk"]),
		Iv:   strVal(m["iv"]),
		Mime: strVal(m["mime"]),
	}
	if !isB64u(a.Epk, 87, 87) || !isB64u(a.Iv, 16, 16) ||
		!strings.HasPrefix(a.Mime, "video/") || len(a.Mime) <= 6 || len(a.Mime) > 100 {
		return VideoEnc{}, false
	}
	return a, true
}

// FileEnc is the sealed-attachment metadata stored in item.file_enc:
// ephemeral ECDH pubkey + IV for the sealed bytes in DATA_DIR/files/<hex>,
// plus the file name/mime/size sealed separately (meta) so the server
// never learns them. Legacy plaintext attachments have file_enc NULL and
// keep file_name/file_size.
type FileEnc struct {
	Epk  string `json:"epk"`
	Iv   string `json:"iv"`
	Meta Sealed `json:"meta"`
}

func isFileEnc(v any) (FileEnc, bool) {
	m, ok := v.(map[string]any)
	if !ok {
		return FileEnc{}, false
	}
	meta, metaOK := isSealed(m["meta"])
	f := FileEnc{Epk: strVal(m["epk"]), Iv: strVal(m["iv"]), Meta: meta}
	if !metaOK || len(meta.Ct) > 2048 || !isB64u(f.Epk, 87, 87) || !isB64u(f.Iv, 16, 16) {
		return FileEnc{}, false
	}
	return f, true
}

func strVal(v any) string {
	s, _ := v.(string)
	return s
}

type Wrapped struct {
	Iv string `json:"iv"`
	Ct string `json:"ct"`
}

func isWrapped(v any) bool {
	s, ok := v.(string)
	if !ok || len(s) > 600 {
		return false
	}
	var w Wrapped
	if err := json.Unmarshal([]byte(s), &w); err != nil {
		return false
	}
	return isB64u(w.Iv, 16, 16) && isB64u(w.Ct, 100, 400)
}

func isAuthKey(v any) bool { return isB64u(v, 43, 43) }
func isSalt(v any) bool    { return isB64u(v, 22, 22) }

// importPublic parses an ECDH P-256 JWK and validates the point is on the
// curve (crypto/ecdh NewPublicKey rejects off-curve points), like
// WebCrypto importKey in e2e.ts isPublicKey.
func importPublic(pubKey string) (*ecdh.PublicKey, error) {
	if len(pubKey) > 300 {
		return nil, errBadKey
	}
	var j struct {
		Kty string `json:"kty"`
		Crv string `json:"crv"`
		X   string `json:"x"`
		Y   string `json:"y"`
	}
	if err := json.Unmarshal([]byte(pubKey), &j); err != nil {
		return nil, err
	}
	if j.Kty != "EC" || j.Crv != "P-256" {
		return nil, errBadKey
	}
	xb, err := unb64u(j.X)
	if err != nil || len(xb) != 32 {
		return nil, errBadKey
	}
	yb, err := unb64u(j.Y)
	if err != nil || len(yb) != 32 {
		return nil, errBadKey
	}
	raw := make([]byte, 0, 65)
	raw = append(raw, 0x04)
	raw = append(raw, xb...)
	raw = append(raw, yb...)
	return ecdh.P256().NewPublicKey(raw)
}

var errBadKey = &simpleError{"bad public key"}

type simpleError struct{ s string }

func (e *simpleError) Error() string { return e.s }

// sealMessage seals plaintext to the sofreh public key exactly like
// e2e.ts seal(): ephemeral ECDH + HKDF-SHA256 (salt=epk, info="sofreh
// message v1") + AES-256-GCM. Returns the JSON string stored in item.enc.
func sealMessage(pubKey, text string) (string, error) {
	recipient, err := importPublic(pubKey)
	if err != nil {
		return "", err
	}
	eph, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return "", err
	}
	epkRaw := eph.PublicKey().Bytes() // 65-byte uncompressed point
	secret, err := eph.ECDH(recipient)
	if err != nil {
		return "", err
	}
	key := make([]byte, 32)
	h := hkdf.New(sha256.New, secret, epkRaw, []byte("sofreh message v1"))
	if _, err := h.Read(key); err != nil {
		return "", err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	iv := make([]byte, 12)
	if _, err := rand.Read(iv); err != nil {
		return "", err
	}
	ct := gcm.Seal(nil, iv, []byte(text), nil)
	s := Sealed{Epk: b64u(epkRaw), Iv: b64u(iv), Ct: b64u(ct)}
	b, err := json.Marshal(s)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

var _ = strings.TrimSpace
