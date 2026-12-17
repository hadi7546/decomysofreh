package app

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestDarametSearchAndMatch(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v2/Donates/Search" || r.Header.Get("Authorization") == "" {
			w.WriteHeader(404)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":[{"amount":200000,"message":"YL-ABC123 thanks"},{"amount":10000,"message":"other"}]}`))
	}))
	defer srv.Close()
	t.Setenv("DARAMET_API_TOKEN", "test-token")
	t.Setenv("DARAMET_API_BASE_URL", srv.URL)
	donations, err := darametSearchDonations(context.Background(), "YL-ABC123")
	if err != nil || len(donations) != 2 {
		t.Fatalf("search: %v %v", donations, err)
	}
	if !donationMatches(donations[0], "YL-ABC123", 20000) {
		t.Fatal("rial amount with code should match")
	}
	if donationMatches(donations[1], "YL-ABC123", 20000) {
		t.Fatal("wrong message must not match")
	}
}

// The code must approve however it was written in the donation message:
// alone, with text around it, lowercase, spaced out, or Persian digits.
func TestDonationMatchesCodeAnyWayWritten(t *testing.T) {
	cases := []struct {
		name    string
		message string
		amount  any
		want    bool
	}{
		{"code alone", "YL-ABC123", 20000, true},
		{"text after", "YL-ABC123 thanks", 20000, true},
		{"text before", "thanks YL-ABC123", 20000, true},
		{"embedded in sentence", "سلام، این برای شکلاته YL-ABC123 ممنون از سایت", 20000, true},
		{"lowercase", "yl-abc123", 20000, true},
		{"mixed case with text", "پرداخت yl-AbC123 انجام شد", 200000, true},
		{"no hyphen", "YLABC123", 20000, true},
		{"spaces inside", "YL - ABC 123", 20000, true},
		{"underscore and punctuation", "(yl_abc123).", 20000, true},
		{"persian digits", "YL-ABC۱۲۳", 20000, true},
		{"arabic digits with text", "کد: yl-abc١٢٣ بود", 20000, true},
		{"zwnj inside", "YL\u200c-\u200cABC123", 20000, true},
		{"persian amount string", "YL-ABC123", "۲۰٬۰۰۰", true},
		{"rial amount string", "YL-ABC123", "200,000", true},
		{"wrong amount", "سلام YL-ABC123 ممنون", 10000, false},
		{"wrong code", "سلام YL-ABC124 ممنون", 20000, false},
		{"no code", "فقط یه دونیت معمولی", 20000, false},
		{"code split by words", "YL ممنون ABC123", 20000, false},
	}
	for _, c := range cases {
		d := map[string]any{"amount": c.amount, "message": c.message}
		if got := donationMatches(d, "YL-ABC123", 20000); got != c.want {
			t.Errorf("%s: donationMatches(%q) = %v, want %v", c.name, c.message, got, c.want)
		}
	}
	if got := extractOrderCode("سلام yl - abc۱۲۳ ممنون"); got != "YL-ABC123" {
		t.Errorf("extractOrderCode = %q, want YL-ABC123", got)
	}
	if got := extractOrderCode("دونیت بدون کد"); got != "" {
		t.Errorf("extractOrderCode without code = %q, want empty", got)
	}
}

// Search may not return a donation whose message is code plus text; the
// poller's recent-donations scan must still find and verify it.
func TestVerifyFallsBackToRecentDonations(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	_, err := sqldb.Exec("INSERT INTO paid_order (id, code, token_hash, sofreh_id, group_id, kind, amount, guest_hash, status, created_at) VALUES ('o10','YL-ABC123','h','s1','s1','chocolate',50000,'g','claimed',1)")
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/api/v2/Donates/All" {
			_, _ = w.Write([]byte(`{"data":[{"donator":"guest","donator_data":{"id":7,"amount":50000,"message":"سلام yl - abc۱۲۳ ممنون از سفره","timestamp":1}}]}`))
			return
		}
		_, _ = w.Write([]byte(`{"data":[]}`))
	}))
	defer srv.Close()
	t.Setenv("DARAMET_API_TOKEN", "test-token")
	t.Setenv("DARAMET_API_BASE_URL", srv.URL)
	recentDonationsMu.Lock()
	recentDonationsCache, recentDonationsBase = nil, ""
	recentDonationsMu.Unlock()
	if n := matchRecentDonations(context.Background()); n != 1 {
		t.Fatalf("want 1 verified via recent scan, got %d", n)
	}
	var status string
	if err := sqldbRead.QueryRow("SELECT status FROM paid_order WHERE id='o10'").Scan(&status); err != nil || status != "verified" {
		t.Fatalf("want verified, got %s %v", status, err)
	}
}

func TestVerifyPaidOrderDetailedReasons(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	_, err := sqldb.Exec("INSERT INTO paid_order (id, code, token_hash, sofreh_id, group_id, kind, amount, guest_hash, status, created_at) VALUES ('o9','YL-XYZ789','h','s1','s1','pinecone',100000,'g','claimed',1)")
	if err != nil {
		t.Fatal(err)
	}
	body := `{"data":[]}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(body))
	}))
	defer srv.Close()
	t.Setenv("DARAMET_API_TOKEN", "test-token")
	t.Setenv("DARAMET_API_BASE_URL", srv.URL)
	if ok, reason := verifyPaidOrderWithDarametDetailed(context.Background(), "o9"); ok || reason != "not_found" {
		t.Fatalf("want not_found, got %v %s", ok, reason)
	}
	if ok, reason := verifyPaidOrderWithDarametDetailed(context.Background(), "o9"); ok || reason != "rate_limited" {
		t.Fatalf("want rate_limited on immediate recheck, got %v %s", ok, reason)
	}
	paidCheckMu.Lock()
	delete(paidCheckLast, "o9")
	paidCheckMu.Unlock()
	body = `{"data":[{"amount":10000,"message":"YL-XYZ789"}]}`
	if ok, reason := verifyPaidOrderWithDarametDetailed(context.Background(), "o9"); ok || reason != "amount_mismatch" {
		t.Fatalf("want amount_mismatch, got %v %s", ok, reason)
	}
	paidCheckMu.Lock()
	delete(paidCheckLast, "o9")
	paidCheckMu.Unlock()
	body = `{"data":[{"amount":100000,"message":"YL-XYZ789"}]}`
	if ok, reason := verifyPaidOrderWithDarametDetailed(context.Background(), "o9"); !ok || reason != "verified" {
		t.Fatalf("want verified, got %v %s", ok, reason)
	}
}
