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

func TestVerifyPaidOrderDetailedReasons(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	_, err := sqldb.Exec("INSERT INTO paid_order (id, code, token_hash, sofreh_id, group_id, kind, amount, guest_hash, status, created_at) VALUES ('o9','YL-XYZ789','h','s1','s1','pinecone',20000,'g','claimed',1)")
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
	body = `{"data":[{"amount":10000,"message":"YL-XYZ789"}]}`
	if ok, reason := verifyPaidOrderWithDarametDetailed(context.Background(), "o9"); ok || reason != "amount_mismatch" {
		t.Fatalf("want amount_mismatch, got %v %s", ok, reason)
	}
	body = `{"data":[{"amount":20000,"message":"YL-XYZ789"}]}`
	if ok, reason := verifyPaidOrderWithDarametDetailed(context.Background(), "o9"); !ok || reason != "verified" {
		t.Fatalf("want verified, got %v %s", ok, reason)
	}
}
