package app

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"strings"
	"time"

	"golang.org/x/crypto/scrypt"
)

func nowMs() int64 { return time.Now().UnixMilli() }

func newID() string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func newHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func newToken() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return b64u(b)
}

func hashToken(token string) string {
	h := sha256.Sum256([]byte(token))
	return hex.EncodeToString(h[:])
}

// scrypt with Node's defaults: N=16384, r=8, p=1, 32-byte key.
// Every call passes the bounded semaphore in guard.go.
func scryptHash(secret, saltHex string) ([]byte, error) {
	return scryptHashCtx(context.Background(), secret, saltHex)
}

func scryptHashCtx(ctx context.Context, secret, saltHex string) ([]byte, error) {
	salt, err := hex.DecodeString(saltHex)
	if err != nil {
		return nil, err
	}
	return scryptKeyCtx(ctx, secret, salt, 32)
}

func scryptKeyCtx(ctx context.Context, secret string, salt []byte, keyLen int) ([]byte, error) {
	release, err := acquireScrypt(ctx)
	if err != nil {
		return nil, err
	}
	defer release()
	return scrypt.Key([]byte(secret), salt, 16384, 8, 1, keyLen)
}

// scryptKeyCtxAdmin is scryptKeyCtx on the admin-only lane (guard.go),
// used solely for admin password verification.
func scryptKeyCtxAdmin(ctx context.Context, secret string, salt []byte, keyLen int) ([]byte, error) {
	release, err := acquireAdminScrypt(ctx)
	if err != nil {
		return nil, err
	}
	defer release()
	return scrypt.Key([]byte(secret), salt, 16384, 8, 1, keyLen)
}

// secret is the raw password for legacy sofrehs, authKey for E2E ones
func checkPassword(ctx context.Context, id, password string) (bool, error) {
	if hidden[id] {
		return false, nil
	}
	var saltHex, hashHex string
	err := sqldbRead.QueryRow("SELECT owner_salt, owner_hash FROM sofreh WHERE id = ?", id).Scan(&saltHex, &hashHex)
	// unknown sofreh still pays for a scrypt so timing does not reveal which ids exist
	if err != nil {
		saltHex = strings.Repeat("00", 16)
	}
	got, err := scryptHashCtx(ctx, password, saltHex)
	if err != nil {
		return false, err
	}
	want, err := hex.DecodeString(hashHex)
	if err != nil || len(want) == 0 {
		return false, nil
	}
	return subtle.ConstantTimeCompare(got, want) == 1, nil
}

// ── Sessions ───────────────────────────────────────────────────────

func newSession(sofrehID string) string {
	token := newToken()
	_, _ = sqldb.Exec("DELETE FROM session WHERE expires_at < ?", nowMs())
	// rotate: a fresh login invalidates every earlier session for this sofreh
	_, _ = sqldb.Exec("DELETE FROM session WHERE sofreh_id = ?", sofrehID)
	_, _ = sqldb.Exec("INSERT INTO session (token_hash, sofreh_id, expires_at) VALUES (?, ?, ?)", hashToken(token), sofrehID, nowMs()+sessionMs)
	return token
}

func hasSession(sofrehID, token string) bool {
	if token == "" || len(token) > 100 || hidden[sofrehID] {
		return false
	}
	var one int
	err := sqldbRead.QueryRow("SELECT 1 FROM session WHERE token_hash = ? AND sofreh_id = ? AND expires_at > ?", hashToken(token), sofrehID, nowMs()).Scan(&one)
	return err == nil
}

// hasGroupSession: owner session for any page of the same logical
// sofreh. The session is minted for the page the owner logged in on,
// but rename/hide-names act on the whole chain and the owner link may
// point at a different page (e.g. a continuation page), so an exact
// page match wrongly rejects the real owner.
func hasGroupSession(sofrehID, token string) bool {
	if hasSession(sofrehID, token) {
		return true
	}
	sid := sessionSofreh(token)
	if sid == nil {
		return false
	}
	g1, g2 := groupIDOf(sofrehID), groupIDOf(*sid)
	if g1 == "" {
		g1 = sofrehID
	}
	if g2 == "" {
		g2 = *sid
	}
	return g1 == g2
}

// sessionSofreh resolves a valid owner session cookie to its sofreh, so
// a support message sent while logged in as owner can link to it.
func sessionSofreh(token string) *string {
	if token == "" || len(token) > 100 {
		return nil
	}
	var id string
	err := sqldbRead.QueryRow("SELECT sofreh_id FROM session WHERE token_hash = ? AND expires_at > ?", hashToken(token), nowMs()).Scan(&id)
	if err != nil || hidden[id] {
		return nil
	}
	return &id
}

func endSession(token string) {
	if token != "" {
		_, _ = sqldb.Exec("DELETE FROM session WHERE token_hash = ?", hashToken(token))
	}
}

func newAdminSession() string { return newAdminSessionFor("") }
func newAdminSessionFor(username string) string {
	token := newToken()
	_, _ = sqldb.Exec("DELETE FROM admin_session WHERE expires_at < ?", nowMs())
	// rotate only this admin's earlier sessions; other admins stay signed in
	if username != "" {
		_, _ = sqldb.Exec("DELETE FROM admin_session WHERE username = ?", username)
	} else {
		_, _ = sqldb.Exec("DELETE FROM admin_session WHERE username IS NULL OR username = ''")
	}
	var u any
	if username != "" {
		u = username
	}
	_, _ = sqldb.Exec("INSERT INTO admin_session (token_hash, expires_at, username) VALUES (?, ?, ?)", hashToken(token), nowMs()+adminSessionMs, u)
	return token
}

func hasAdminSession(token string) bool {
	if token == "" || len(token) > 100 {
		return false
	}
	var one int
	err := sqldbRead.QueryRow("SELECT 1 FROM admin_session WHERE token_hash = ? AND expires_at > ?", hashToken(token), nowMs()).Scan(&one)
	return err == nil
}

func endAdminSession(token string) {
	if token != "" {
		_, _ = sqldb.Exec("DELETE FROM admin_session WHERE token_hash = ?", hashToken(token))
	}
}
