package app

import (
	crand "crypto/rand"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"
)

// writeImage sends a complete image body with Content-Length set.
// Without it Go falls back to chunked transfer encoding and the
// Parspack CDN refuses to cache the response (wcdn-status: NFC,
// ContentLength_ResponseHeader), so every carpet/item/OG image was
// fetched from origin on every view.
func writeImage(w http.ResponseWriter, body []byte) {
	w.Header().Set("Content-Length", strconv.Itoa(len(body)))
	w.WriteHeader(200)
	_, _ = w.Write(body)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v)
}

// bad mirrors guard.ts bad(): {"error":msg}, no Cache-Control ever.
func bad(w http.ResponseWriter, msg string, status int) {
	if status == 0 {
		status = 400
	}
	writeJSON(w, status, map[string]string{"error": msg})
}

// encodeURIComponent mirrors the JS builtin: everything except
// A-Za-z0-9 and - _ . ! ~ * ' ( ) is %XX-escaped (UTF-8 bytes).
func encodeURIComponent(s string) string {
	const hex = "0123456789ABCDEF"
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z' || c >= '0' && c <= '9' ||
			c == '-' || c == '_' || c == '.' || c == '!' || c == '~' ||
			c == '*' || c == '\'' || c == '(' || c == ')' {
			b.WriteByte(c)
		} else {
			b.WriteByte('%')
			b.WriteByte(hex[c>>4])
			b.WriteByte(hex[c&0xf])
		}
	}
	return b.String()
}

// decodeURIComponent mirrors the JS builtin ('+' stays a literal plus).
// Node THROWS on a malformed %-escape or invalid UTF-8, turning the
// request into a 500; here we consciously fall back to the raw value
// instead (spec §3 allows the fix) — a garbage cookie then simply fails
// its token/session check like any other invalid value.
func decodeURIComponent(s string) string {
	if !strings.Contains(s, "%") {
		return s
	}
	var b []byte
	for i := 0; i < len(s); i++ {
		if s[i] != '%' {
			b = append(b, s[i])
			continue
		}
		if i+2 >= len(s) {
			return s
		}
		n, err := strconv.ParseUint(s[i+1:i+3], 16, 8)
		if err != nil {
			return s
		}
		b = append(b, byte(n))
		i += 2
	}
	if !utf8.Valid(b) {
		return s
	}
	return string(b)
}

// setCookie mirrors lib/cookies.ts cookie(): HttpOnly; Secure; SameSite=Lax.
func setCookie(w http.ResponseWriter, name, value string, maxAge int) {
	w.Header().Add("Set-Cookie", name+"="+encodeURIComponent(value)+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age="+itoa(maxAge))
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var b [20]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		b[i] = '-'
	}
	return string(b[i:])
}

// readCookie mirrors lib/cookies.ts: first (?:^|;\s*)name=([^;]*) match in
// the raw Cookie header, decodeURIComponent'd. "" when absent.
func readCookie(r *http.Request, name string) string {
	header := strings.Join(r.Header.Values("Cookie"), "; ")
	for i := 0; i < len(header); {
		// candidate match starts at i (start of header, or just after ';')
		j := i
		if i > 0 {
			for j < len(header) && (header[j] == ' ' || header[j] == '\t' ||
				header[j] == '\n' || header[j] == '\r' || header[j] == '\f' || header[j] == '\v') {
				j++
			}
		}
		if strings.HasPrefix(header[j:], name+"=") {
			v := header[j+len(name)+1:]
			if k := strings.IndexByte(v, ';'); k >= 0 {
				v = v[:k]
			}
			return decodeURIComponent(v)
		}
		k := strings.IndexByte(header[i:], ';')
		if k < 0 {
			break
		}
		i += k + 1
	}
	return ""
}

const (
	ownerCookie   = "__Host-sofreh_owner"
	adminCookie   = "__Host-sofreh_admin"
	guestCookie   = "sofreh_guest"
	contactCookie = "__Host-sofreh_contact"
)

// mintOrReuse: a valid 32-char b64url cookie token is reused as-is;
// missing/invalid mints a fresh one (24 random bytes b64url = 32 chars).
// The caller attaches Set-Cookie only on its success response, like Node.
func mintOrReuse(r *http.Request, cookie string) (string, bool) {
	existing := readCookie(r, cookie)
	if len(existing) == 32 && isB64u(existing, 32, 32) {
		return existing, false
	}
	b := make([]byte, 24)
	_, _ = crand.Read(b)
	return b64u(b), true
}

func guestID(r *http.Request) (string, bool) { return mintOrReuse(r, guestCookie) }

// contactID is a separate identity from the guest id. Its hash is also
// stored as sofreh creator_hash at creation, so admin can link a support
// message to the sender's own sofreh (Hadi's request, 2026-12-13).
func contactID(r *http.Request) (string, bool) { return mintOrReuse(r, contactCookie) }

// readCapped mirrors body.ts readCapped: streams the body enforcing the
// byte cap before any parsing (Content-Length is never consulted).
// tooLarge=true covers both over-cap and stream read errors. No body
// yields an empty slice. Reading stops as soon as the cap is exceeded.
func readCapped(r *http.Request, max int64) ([]byte, bool) {
	if r.Body == nil {
		return []byte{}, false
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, max+1))
	if err != nil || int64(len(b)) > max {
		return nil, true
	}
	return b, false
}

// decodeJSONCapped mirrors body.ts readJsonCapped. ok=false means the body
// did not parse as JSON (including empty); tooLarge distinguishes the 413
// case. A body that parses but is not a JSON object (array/null/scalar)
// returns a nil map with ok=true, so handlers apply their own
// typeof-object check exactly like Node.
func decodeJSONCapped(r *http.Request, max int64) (body map[string]any, tooLarge bool, ok bool) {
	b, tooLarge := readCapped(r, max)
	if tooLarge {
		return nil, true, false
	}
	var v any
	if err := json.Unmarshal(b, &v); err != nil {
		return nil, false, false
	}
	m, _ := v.(map[string]any)
	return m, false, true
}
