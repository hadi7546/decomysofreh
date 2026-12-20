package app

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPlusSalesRoutesRequireAdmin(t *testing.T) {
	mux := http.NewServeMux()
	registerPlusSalesRoutes(mux)
	for _, route := range []struct{ method, path string }{
		{"POST", "/api/admin/plus-sales/import"},
		{"GET", "/api/admin/plus-sales"},
	} {
		req := httptest.NewRequest(route.method, route.path, nil)
		if _, pattern := mux.Handler(req); pattern != route.method+" "+route.path {
			t.Fatalf("unexpected route for %s: %q", route.path, pattern)
		}
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, req)
		if w.Code != 404 || w.Body.Len() != 0 {
			t.Errorf("%s: got %d %q, want empty 404", route.path, w.Code, w.Body.String())
		}
	}
}

func TestPlusSalesImportClaimMatching(t *testing.T) {
	setupTicketTest(t)
	var kind string
	var price int64
	for _, item := range defaultItemCatalog {
		if p := paidItemPrices()[item.kind]; p > 1 {
			kind, price = item.kind, p
			break
		}
	}
	if kind == "" {
		t.Fatal("missing paid item fixture")
	}
	code := "EJK-827"
	saveItemConfigOverrides(map[string]itemConfigOverride{kind: {PlusProductID: &code}})
	claim := func(id, email string) {
		t.Helper()
		if _, err := sqldb.Exec(`INSERT INTO payment_claim
			(id, token_hash, email, kind, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
			id, newID(), email, kind, price, nowMs()); err != nil {
			t.Fatal(err)
		}
	}
	check := func(id, status string) {
		t.Helper()
		if c := getPaymentClaim(id); c == nil || c.Status != status {
			t.Fatalf("claim %s: got %+v, want %s", id, c, status)
		}
	}
	importSale := func(s plusSaleIn, want int) {
		t.Helper()
		if n, ok := importPlusSales([]plusSaleIn{s}); !ok || n != 1 {
			t.Fatalf("import %s: %d, %v", s.Ref, n, ok)
		}
		if got := autoApproveClaims(); got != want {
			t.Fatalf("approved %d claims, want %d", got, want)
		}
	}
	s := plusSaleIn{Ref: "01234567890", Email: "a@example.com", Amount: price - 1, ProductID: code, PurchasedAt: nowMs()}
	claim("first", s.Email)
	importSale(s, 0)
	check("first", "pending")
	s.Amount = price
	importSale(s, 1)
	check("first", "approved")
	claim("second", s.Email)
	importSale(s, 0)
	check("second", "pending")
	var storedKind, match string
	if err := sqldbRead.QueryRow("SELECT kind, matched_order_id FROM plus_sale WHERE daramet_ref=?", s.Ref).Scan(&storedKind, &match); err != nil || storedKind != kind || match != "claim:first" {
		t.Fatalf("stored sale: kind=%q match=%q err=%v", storedKind, match, err)
	}

	s.Ref, s.Email, s.ProductID = "01234567891", "b@example.com", "unknown"
	importSale(s, 0)
	claim("later", s.Email)
	if got := autoApproveClaims(); got != 1 {
		t.Fatalf("later approvals: %d", got)
	}
	check("later", "approved")
	check("second", "pending")
}
