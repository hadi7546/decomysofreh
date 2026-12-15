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
