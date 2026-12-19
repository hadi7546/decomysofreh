package app

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

func setupReferralTest(t *testing.T) {
	t.Helper()
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	t.Cleanup(func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead })
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { sqldb.Close(); sqldbRead.Close() })
	capCacheMu.Lock()
	capCacheSet = false
	capCacheMu.Unlock()
}

func insertReferralCode(t *testing.T, id, code string, capacity, enabled int) {
	t.Helper()
	now := nowMs()
	if _, err := sqldb.Exec(
		"INSERT INTO referral_code (id, code, label, capacity, used, enabled, created_at, updated_at) VALUES (?, ?, 'تست', ?, 0, ?, ?, ?)",
		id, code, capacity, enabled, now, now); err != nil {
		t.Fatal(err)
	}
}

// A referral link creates past both the total and hourly caps until
// its own capacity runs out; then the normal caps apply again.
func TestReferralCodeBypassesCaps(t *testing.T) {
	setupReferralTest(t)
	now := nowMs()
	if _, err := sqldb.Exec(
		"INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('s0','s','h','n','toranj',?,'s0',0)", now); err != nil {
		t.Fatal(err)
	}
	setSetting("max_sofrehs", "1")
	setSetting("hourly_cap", "1")
	insertReferralCode(t, "rc1", "yalda-test", 2, 1)

	keys := Keys{KdfSalt: "salt", AuthKey: "auth", PubKey: "pub", WrappedKey: "wrapped"}
	if _, err := createSofreh("بدون کد", "toranj", nil, keys, nil, "creator", "", nil, false); !errors.Is(err, errCapReached) {
		t.Fatalf("without code err = %v, want cap reached", err)
	}
	for i := 0; i < 2; i++ {
		id, err := createSofreh("با کد", "toranj", nil, keys, nil, "creator", "YALDA-TEST", nil, false)
		if err != nil {
			t.Fatalf("create %d with code: %v", i, err)
		}
		var codeID string
		if err := sqldb.QueryRow("SELECT referral_code_id FROM sofreh WHERE id = ?", id).Scan(&codeID); err != nil || codeID != "rc1" {
			t.Fatalf("sofreh referral_code_id = %q, %v", codeID, err)
		}
	}
	if got := referralRemaining("yalda-test"); got != 0 {
		t.Fatalf("remaining = %d, want 0", got)
	}
	if _, err := createSofreh("سوم", "toranj", nil, keys, nil, "creator", "yalda-test", nil, false); !errors.Is(err, errCapReached) {
		t.Fatalf("exhausted code err = %v, want cap reached", err)
	}
	codes := listReferralCodes()
	if len(codes) != 1 || codes[0].Used != 2 || codes[0].Remaining != 0 || codes[0].LastUsedAt == nil {
		t.Fatalf("stats = %+v", codes)
	}
	// Disabled codes never bypass.
	insertReferralCode(t, "rc2", "disabled-code", 5, 0)
	if got := referralRemaining("disabled-code"); got != 0 {
		t.Fatalf("disabled remaining = %d, want 0", got)
	}
}

// Concurrent creates on a one-slot code: exactly one wins the slot.
func TestReferralCodeConcurrentClaim(t *testing.T) {
	setupReferralTest(t)
	setSetting("max_sofrehs", "0")
	setSetting("hourly_cap", "1")
	now := nowMs()
	if _, err := sqldb.Exec(
		"INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('s0','s','h','n','toranj',?,'s0',0)", now); err != nil {
		t.Fatal(err)
	}
	insertReferralCode(t, "rc1", "one-slot", 1, 1)
	keys := Keys{KdfSalt: "salt", AuthKey: "auth", PubKey: "pub", WrappedKey: "wrapped"}
	var wg sync.WaitGroup
	results := make(chan error, 8)
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := createSofreh("هم‌زمان", "toranj", nil, keys, nil, "creator", "one-slot", nil, false)
			results <- err
		}()
	}
	wg.Wait()
	close(results)
	ok := 0
	for err := range results {
		if err == nil {
			ok++
		}
	}
	if ok != 1 {
		t.Fatalf("concurrent successes = %d, want 1", ok)
	}
	if codes := listReferralCodes(); len(codes) != 1 || codes[0].Used != 1 {
		t.Fatalf("used after race = %+v", codes)
	}
}

// Admin CRUD: create (custom + generated), duplicate, update/disable,
// delete; unauthenticated is an empty 404.
func TestReferralCodeAdminCRUD(t *testing.T) {
	setupReferralTest(t)
	if _, err := sqldb.Exec("INSERT INTO admin_session (token_hash, expires_at) VALUES (?, ?)",
		hashToken("test-admin-token"), nowMs()+60_000); err != nil {
		t.Fatal(err)
	}
	call := func(handler http.HandlerFunc, method, target, body string, auth bool) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, target, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if auth {
			req.AddCookie(&http.Cookie{Name: adminCookie, Value: "test-admin-token"})
		}
		// PathValue needs the mux pattern; set it the way ServeMux does.
		req.SetPathValue("id", "rc-custom")
		rec := httptest.NewRecorder()
		handler(rec, req)
		return rec
	}

	if rec := call(handleAdminReferralCodes, "GET", "/api/admin/referral-codes", "", false); rec.Code != 404 || rec.Body.Len() != 0 {
		t.Fatalf("unauthenticated = %d %q, want empty 404", rec.Code, rec.Body.String())
	}
	rec := call(handleAdminReferralCodeCreate, "POST", "/api/admin/referral-codes",
		`{"label":"اینستاگرام","code":"Insta-Yalda","capacity":50}`, true)
	if rec.Code != 200 {
		t.Fatalf("create = %d %s", rec.Code, rec.Body.String())
	}
	var created struct {
		Code ReferralCode `json:"code"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil || created.Code.Code != "insta-yalda" || created.Code.Remaining != 50 {
		t.Fatalf("created = %+v, %v", created, err)
	}
	// Point the path value at the real row for update/delete.
	customID := created.Code.ID
	callID := func(handler http.HandlerFunc, method, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "/api/admin/referral-codes/"+customID, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(&http.Cookie{Name: adminCookie, Value: "test-admin-token"})
		req.SetPathValue("id", customID)
		rec := httptest.NewRecorder()
		handler(rec, req)
		return rec
	}
	if rec := call(handleAdminReferralCodeCreate, "POST", "/api/admin/referral-codes",
		`{"label":"تکراری","code":"insta-yalda","capacity":5}`, true); rec.Code != 409 {
		t.Fatalf("duplicate = %d, want 409", rec.Code)
	}
	if rec := call(handleAdminReferralCodeCreate, "POST", "/api/admin/referral-codes",
		`{"label":"خودکار","capacity":10}`, true); rec.Code != 200 {
		t.Fatalf("generated create = %d %s", rec.Code, rec.Body.String())
	}
	if rec := call(handleAdminReferralCodeCreate, "POST", "/api/admin/referral-codes",
		`{"label":"بد","code":"x","capacity":10}`, true); rec.Code != 400 {
		t.Fatalf("invalid code = %d, want 400", rec.Code)
	}
	if rec := callID(handleAdminReferralCodeUpdate, "PATCH", `{"capacity":80,"enabled":false}`); rec.Code != 200 {
		t.Fatalf("update = %d %s", rec.Code, rec.Body.String())
	}
	if got := referralRemaining("insta-yalda"); got != 0 {
		t.Fatalf("disabled after update remaining = %d, want 0", got)
	}
	if c := referralCodeByID(customID); c == nil || c.Capacity != 80 || c.Enabled {
		t.Fatalf("after update = %+v", c)
	}
	if rec := callID(handleAdminReferralCodeDelete, "DELETE", ""); rec.Code != 200 {
		t.Fatalf("delete = %d %s", rec.Code, rec.Body.String())
	}
	if referralCodeByID(customID) != nil {
		t.Fatal("code still present after delete")
	}
}
