package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRecoveryNormalizeAndMask(t *testing.T) {
	if got := normalizeRecoveryCode("abcde-fghjk-mnpqr-stvwx-yz012"); got != "ABCDEFGHJKMNPQRSTVWXYZ012" {
		t.Fatalf("normalize = %q", got)
	}
	if got := normalizeRecoveryCode("۱۲۳۴۵"); got != "12345" {
		t.Fatalf("persian digits = %q", got)
	}
	if got := maskEmail("hadi7546@gmail.com"); got != "ha***@gmail.com" {
		t.Fatalf("mask = %q", got)
	}
	if validEmail("not-an-email") || !validEmail("a@b.co") {
		t.Fatal("validEmail wrong")
	}
}

func TestRecoveryResetFlow(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	t.Setenv("SMTP_HOST", "")
	t.Setenv("WEBLINES_EMAIL_KEY", "")
	t.Setenv("RESEND_API_KEY", "")

	wrapped := `{"iv":"AAAAAAAAAAAAAAAA","ct":"` + strings.Repeat("A", 120) + `"}`
	code := "ABCDEFGHJKMNPQRSTVWXYZ0123"[:26]
	if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, username, kdf_salt, wrapped_key) VALUES ('s0','s','h','n','toranj',1,'s0',0,'tara_2026','AAAAAAAAAAAAAAAAAAAAAA',?)", wrapped); err != nil {
		t.Fatal(err)
	}
	if err := saveRecovery("s0", "tara@example.com", wrapped, recoveryCodeHash(code)); err != nil {
		t.Fatal(err)
	}
	if _, err := sqldb.Exec("INSERT INTO session (token_hash, sofreh_id, expires_at) VALUES ('t0','s0',9999999999999)"); err != nil {
		t.Fatal(err)
	}

	call := func(handler http.HandlerFunc, body string) (int, map[string]any) {
		req := httptest.NewRequest("POST", "/x", strings.NewReader(body))
		rec := httptest.NewRecorder()
		handler(rec, req)
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}

	// Wrong code is rejected and counts toward the lockout.
	if status, _ := call(handleRecoveryVerify, `{"username":"tara_2026","code":"ZZZZZZZZZZZZZZZZZZZZZZZZZZ"}`); status != 401 {
		t.Fatalf("wrong code status = %d", status)
	}
	// Right code, typed lowercase with dashes and Persian digits, verifies.
	typed := strings.ToLower(formatRecoveryCode(code))
	if status, out := call(handleRecoveryVerify, `{"username":"tara_2026","code":"`+typed+`"}`); status != 200 || out["recoveryWrappedKey"] != wrapped {
		t.Fatalf("verify status/out = %d %v", status, out)
	}
	// Reset installs new credentials and a fresh code; sessions die.
	newCode := "0123456789ABCDEFGHJKMNPQRS"[:26]
	body := `{"username":"tara_2026","code":"` + code + `","kdfSalt":"BBBBBBBBBBBBBBBBBBBBBB","authKey":"` + strings.Repeat("A", 43) +
		`","wrappedKey":` + jsonStr(wrapped) + `,"recoveryWrappedKey":` + jsonStr(wrapped) +
		`,"recoveryCodeHash":"` + recoveryCodeHash(newCode) + `","recoveryCode":"` + newCode + `"}`
	if status, out := call(handleRecoveryReset, body); status != 200 || out["emailSent"] != false {
		t.Fatalf("reset status/out = %d %v", status, out)
	}
	var sessions int
	_ = sqldb.QueryRow("SELECT count(*) FROM session").Scan(&sessions)
	if sessions != 0 {
		t.Fatalf("sessions left: %d", sessions)
	}
	// Old code is dead, new code works.
	if status, _ := call(handleRecoveryVerify, `{"username":"tara_2026","code":"`+code+`"}`); status != 401 {
		t.Fatalf("old code status = %d", status)
	}
	if status, _ := call(handleRecoveryVerify, `{"username":"tara_2026","code":"`+newCode+`"}`); status != 200 {
		t.Fatalf("new code status = %d", status)
	}
}

func jsonStr(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}
