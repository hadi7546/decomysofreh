package app

import (
	"context"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Logged-in owner changes the password without the current one: the
// current session stays valid, other sessions end, the old authKey
// stops working and the new one works, on every page of the group.
func TestChangePasswordKeepsCurrentSession(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()

	oldSalt := newHex(16)
	oldHash, err := scryptHash(strings.Repeat("a", 43), oldSalt)
	if err != nil {
		t.Fatal(err)
	}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := sqldb.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	for _, p := range []struct {
		id   string
		page int
	}{{"p0", 0}, {"p1", 1}} {
		exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, kdf_salt, pub_key, wrapped_key, group_id, page) VALUES (?, ?, ?, 'n', 'toranj', 1, ?, 'pub', ?, 'p0', ?)",
			p.id, oldSalt, hex.EncodeToString(oldHash), strings.Repeat("s", 22), `{"iv":"`+strings.Repeat("i", 16)+`","ct":"`+strings.Repeat("c", 120)+`"}`, p.page)
	}
	keep := newSession("p0")
	other := "other-token-value"
	exec("INSERT INTO session (token_hash, sofreh_id, expires_at) VALUES (?, 'p1', 9999999999999)", hashToken(other))

	newAuth := strings.Repeat("b", 43)
	body := `{"kdfSalt":"` + strings.Repeat("n", 22) + `","authKey":"` + newAuth + `","wrappedKey":"{\"iv\":\"` + strings.Repeat("j", 16) + `\",\"ct\":\"` + strings.Repeat("d", 120) + `\"}"}`
	call := func(cookie string) int {
		req := httptest.NewRequest("POST", "/api/sofreh/p0/owner/password", strings.NewReader(body))
		req.SetPathValue("id", "p0")
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: ownerCookie, Value: cookie})
		}
		rec := httptest.NewRecorder()
		handleOwnerPassword(rec, req)
		return rec.Code
	}
	if code := call(""); code != 401 {
		t.Fatalf("unauthenticated: got %d, want 401", code)
	}
	if code := call("wrong-token"); code != 401 {
		t.Fatalf("wrong session: got %d, want 401", code)
	}
	if code := call(keep); code != 200 {
		t.Fatalf("change: got %d, want 200", code)
	}
	if !hasSession("p0", keep) {
		t.Fatal("current session must stay valid after password change")
	}
	if hasSession("p1", other) {
		t.Fatal("other sessions must end after password change")
	}
	for _, id := range []string{"p0", "p1"} {
		okOld, err := checkPassword(context.Background(), id, strings.Repeat("a", 43))
		if err != nil || okOld {
			t.Fatalf("%s: old authKey still works (ok=%v err=%v)", id, okOld, err)
		}
		okNew, err := checkPassword(context.Background(), id, newAuth)
		if err != nil || !okNew {
			t.Fatalf("%s: new authKey does not work (ok=%v err=%v)", id, okNew, err)
		}
		keys := ownerKeys(id)
		if keys == nil || keys.KdfSalt == nil || *keys.KdfSalt != strings.Repeat("n", 22) {
			t.Fatalf("%s: kdf salt not rotated: %+v", id, keys)
		}
	}
	// Bad shapes are rejected without touching the stored keys.
	req := httptest.NewRequest("POST", "/api/sofreh/p0/owner/password", strings.NewReader(`{"kdfSalt":"x","authKey":"y","wrappedKey":"z"}`))
	req.SetPathValue("id", "p0")
	req.AddCookie(&http.Cookie{Name: ownerCookie, Value: keep})
	rec := httptest.NewRecorder()
	handleOwnerPassword(rec, req)
	if rec.Code != 400 {
		t.Fatalf("bad shape: got %d, want 400", rec.Code)
	}
	if ok, _ := checkPassword(context.Background(), "p0", newAuth); !ok {
		t.Fatal("bad-shape attempt must not change the password")
	}
}

// Legacy sofreh (no keys yet) cannot change password this way; it must
// log in once with its password first.
func TestChangePasswordLegacyRejected(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()

	if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('leg','s','h','n','toranj',1,'leg',0)"); err != nil {
		t.Fatal(err)
	}
	token := newSession("leg")
	body := `{"kdfSalt":"` + strings.Repeat("n", 22) + `","authKey":"` + strings.Repeat("b", 43) + `","wrappedKey":"{\"iv\":\"` + strings.Repeat("j", 16) + `\",\"ct\":\"` + strings.Repeat("d", 120) + `\"}"}`
	req := httptest.NewRequest("POST", "/api/sofreh/leg/owner/password", strings.NewReader(body))
	req.SetPathValue("id", "leg")
	req.AddCookie(&http.Cookie{Name: ownerCookie, Value: token})
	rec := httptest.NewRecorder()
	handleOwnerPassword(rec, req)
	if rec.Code != 409 {
		t.Fatalf("legacy: got %d, want 409", rec.Code)
	}
	if !hasSession("leg", token) {
		t.Fatal("legacy rejection must not end the session")
	}
}
