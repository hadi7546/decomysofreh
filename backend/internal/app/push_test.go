package app

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"math/big"
	"strings"
	"testing"
)

// decryptPush reverses encryptPushPayload the way a browser would
// (RFC 8291 receiver side), proving the wire format is right.
func decryptPush(t *testing.T, body []byte, uaPriv *ecdh.PrivateKey, authSecret []byte) []byte {
	t.Helper()
	if len(body) < 16+4+1+65 {
		t.Fatalf("short body %d", len(body))
	}
	salt := body[:16]
	rs := binary.BigEndian.Uint32(body[16:20])
	if rs != 4096 {
		t.Fatalf("rs = %d", rs)
	}
	idLen := int(body[20])
	asPubBytes := body[21 : 21+idLen]
	sealed := body[21+idLen:]
	asPub, err := ecdh.P256().NewPublicKey(asPubBytes)
	if err != nil {
		t.Fatal(err)
	}
	shared, err := uaPriv.ECDH(asPub)
	if err != nil {
		t.Fatal(err)
	}
	info := append([]byte("WebPush: info\x00"), uaPriv.PublicKey().Bytes()...)
	info = append(info, asPubBytes...)
	ikm, err := hkdf.Key(sha256.New, shared, authSecret, string(info), 32)
	if err != nil {
		t.Fatal(err)
	}
	cek, _ := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: aes128gcm\x00", 16)
	nonce, _ := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: nonce\x00", 12)
	block, _ := aes.NewCipher(cek)
	gcm, _ := cipher.NewGCM(block)
	plain, err := gcm.Open(nil, nonce, sealed, nil)
	if err != nil {
		t.Fatal(err)
	}
	if plain[len(plain)-1] != 0x02 {
		t.Fatalf("delimiter = %x", plain[len(plain)-1])
	}
	return plain[:len(plain)-1]
}

func TestPushEncryptionRoundtrip(t *testing.T) {
	uaPriv, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	auth := make([]byte, 16)
	if _, err := rand.Read(auth); err != nil {
		t.Fatal(err)
	}
	payload := pushPayloadText("سارا", false, "abc123")
	body, err := encryptPushPayload(payload, b64uEnc.EncodeToString(uaPriv.PublicKey().Bytes()), b64uEnc.EncodeToString(auth))
	if err != nil {
		t.Fatal(err)
	}
	got := decryptPush(t, body, uaPriv, auth)
	if string(got) != string(payload) {
		t.Fatalf("payload mismatch: %s", got)
	}
}

func TestPushPayloadHidesName(t *testing.T) {
	hidden := string(pushPayloadText("سارا", true, "abc"))
	if strings.Contains(hidden, "سارا") {
		t.Fatalf("hidden-names payload leaks guest name: %s", hidden)
	}
	shown := string(pushPayloadText("سارا", false, "abc"))
	if !strings.Contains(shown, "سارا") {
		t.Fatalf("public payload should name the guest: %s", shown)
	}
	var decoded map[string]string
	if err := json.Unmarshal([]byte(shown), &decoded); err != nil {
		t.Fatal(err)
	}
	if decoded["url"] != "/s/abc/owner" {
		t.Fatalf("url = %s", decoded["url"])
	}
}

func TestVapidJWTVerifies(t *testing.T) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	jwt, err := vapidJWT(key, "https://fcm.googleapis.com")
	if err != nil {
		t.Fatal(err)
	}
	parts := strings.Split(jwt, ".")
	if len(parts) != 3 {
		t.Fatalf("jwt parts = %d", len(parts))
	}
	sig, err := b64uEnc.DecodeString(parts[2])
	if err != nil || len(sig) != 64 {
		t.Fatalf("sig len = %d err %v", len(sig), err)
	}
	digest := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	r := new(big.Int).SetBytes(sig[:32])
	s := new(big.Int).SetBytes(sig[32:])
	if !ecdsa.Verify(&key.PublicKey, digest[:], r, s) {
		t.Fatal("jwt signature does not verify")
	}
	claimsRaw, _ := b64uEnc.DecodeString(parts[1])
	var claims map[string]any
	if err := json.Unmarshal(claimsRaw, &claims); err != nil {
		t.Fatal(err)
	}
	if claims["aud"] != "https://fcm.googleapis.com" {
		t.Fatalf("aud = %v", claims["aud"])
	}
}

func TestValidPushEndpoint(t *testing.T) {
	for _, ok := range []string{
		"https://fcm.googleapis.com/fcm/send/abc",
		"https://updates.push.services.mozilla.com/wpush/v2/abc",
		"https://web.push.apple.com/Qabc",
	} {
		if !validPushEndpoint(ok) {
			t.Errorf("rejected %s", ok)
		}
	}
	for _, badURL := range []string{
		"http://fcm.googleapis.com/x",
		"https://localhost/x",
		"https://127.0.0.1/x",
		"https://192.168.1.1/x",
		"not a url",
		"",
	} {
		if validPushEndpoint(badURL) {
			t.Errorf("accepted %s", badURL)
		}
	}
}
