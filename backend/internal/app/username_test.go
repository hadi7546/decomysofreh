package app

import (
	"bytes"
	"crypto/ecdh"
	crand "crypto/rand"
	"encoding/base64"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestNormalizeUsername(t *testing.T) {
	if u, ok := normalizeUsername(" @Tara_2026 "); !ok || u != "tara_2026" {
		t.Fatalf("got %q %v", u, ok)
	}
	for _, bad := range []string{"ab", "abc", "abcd", "admin", "تارا", "a b", "-abc"} {
		if _, ok := normalizeUsername(bad); ok {
			t.Fatalf("accepted %q", bad)
		}
	}
	if _, ok := normalizeUsername("abcde"); !ok {
		t.Fatal("rejected 5-character username")
	}
	// Usernames registered before the 5-character minimum still sign in.
	if _, ok := normalizeExistingUsername("abcd"); !ok {
		t.Fatal("rejected legacy 4-character username for sign-in")
	}
}

func setupCreationTest(t *testing.T) {
	t.Helper()
	setupReferralTest(t)
	previous := hits
	hits = newHitTable()
	t.Cleanup(func() { hits = previous })
}

func creationRequest(t *testing.T, username, design string, photo []byte) *http.Request {
	t.Helper()
	priv, err := ecdh.P256().GenerateKey(crand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	pub := priv.PublicKey().Bytes()
	pubKey, _ := json.Marshal(map[string]string{
		"kty": "EC", "crv": "P-256",
		"x": base64.RawURLEncoding.EncodeToString(pub[1:33]),
		"y": base64.RawURLEncoding.EncodeToString(pub[33:65]),
	})
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	fields := map[string]string{
		"name": "تارا", "design": design,
		"kdfSalt": strings.Repeat("A", 22), "authKey": strings.Repeat("A", 43),
		"pubKey":     string(pubKey),
		"wrappedKey": `{"iv":"` + strings.Repeat("A", 16) + `","ct":"` + strings.Repeat("A", 120) + `"}`,
	}
	if username != "" {
		fields["username"] = username
	}
	for k, v := range fields {
		if err := mw.WriteField(k, v); err != nil {
			t.Fatal(err)
		}
	}
	if photo != nil {
		part, err := mw.CreateFormFile("image", "photo.jpg")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := part.Write(photo); err != nil {
			t.Fatal(err)
		}
	}
	if err := mw.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("POST", "/api/sofreh", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	return req
}

func TestCreateSofrehRequiresUsername(t *testing.T) {
	setupCreationTest(t)
	create := func(username string) *httptest.ResponseRecorder {
		req := creationRequest(t, username, "toranj", nil)
		rec := httptest.NewRecorder()
		handleCreateSofreh(rec, req)
		return rec
	}

	if rec := create(""); rec.Code != 400 || !strings.Contains(rec.Body.String(), "نام کاربری") {
		t.Fatalf("no username: %d %s", rec.Code, rec.Body.String())
	}
	if rec := create("tara_2026"); rec.Code != 200 {
		t.Fatalf("with username: %d %s", rec.Code, rec.Body.String())
	}
	if rec := create("tara_2026"); rec.Code != 409 {
		t.Fatalf("duplicate username: %d %s", rec.Code, rec.Body.String())
	}
	// Existing sofrehs without a username stay untouched and can claim one.
	if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, pub_key) VALUES ('old1','s','h','قدیمی','toranj',1,'old1',0,'pk')"); err != nil {
		t.Fatal(err)
	}
	var got *string
	if err := sqldb.QueryRow("SELECT username FROM sofreh WHERE id='old1'").Scan(&got); err != nil || got != nil {
		t.Fatalf("legacy username: %v %v", got, err)
	}
}

// Username lives on page 0; opening the owner page via a continuation
// page must still report it, or the claim prompt reappears forever.
func TestOwnerViewUsernameFromFirstPage(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, pub_key, username) VALUES ('p0','s','h','هادی','toranj',1,'p0',0,'pk','hadi_2026'),('p1','s','h','هادی','toranj',2,'p0',1,'pk',NULL)"); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("GET", "/api/sofreh/p1/owner", nil)
	req.SetPathValue("id", "p1")
	req.AddCookie(&http.Cookie{Name: ownerCookie, Value: newSession("p1")})
	rec := httptest.NewRecorder()
	handleOwnerView(rec, req)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"username":"hadi_2026"`) {
		t.Fatalf("owner view via continuation: %d %s", rec.Code, rec.Body.String())
	}
}
