package app

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPlusSalesCSVImportAutoApprovesClaim(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	ensureGiftSchema()
	ensurePaymentClaimSchema()

	// Claim first (pending), then CSV import auto-approves it.
	rec := httptest.NewRecorder()
	r := httptest.NewRequest("POST", "/api/payment-claims",
		strings.NewReader(`{"email":"sara@example.com","kind":"chocolate"}`))
	r.RemoteAddr = "192.0.2.30:1234"
	handlePaymentClaimCreate(rec, r)
	if rec.Code != 200 {
		t.Fatalf("claim = %d %s", rec.Code, rec.Body.String())
	}
	if d := decodeBody(t, rec); d["claim"].(map[string]any)["status"] != "pending" {
		t.Fatalf("claim should start pending: %v", d)
	}

	sales, ok := parsePlusSalesCSV("ref,email,amount,kind,productId\nSALE1,sara@example.com,50000,chocolate,EJK-827\n")
	if !ok || len(sales) != 1 {
		t.Fatalf("csv parse = %+v %v", sales, ok)
	}
	if _, ok := importPlusSales(sales); !ok {
		t.Fatal("import failed")
	}
	if n := autoApproveClaims(); n != 1 {
		t.Fatalf("auto approved = %d", n)
	}
	var status string
	_ = sqldbRead.QueryRow("SELECT status FROM payment_claim WHERE email='sara@example.com'").Scan(&status)
	if status != "approved" {
		t.Fatalf("claim status = %s", status)
	}
	// Same sale cannot approve a second claim.
	rec = httptest.NewRecorder()
	r = httptest.NewRequest("POST", "/api/payment-claims",
		strings.NewReader(`{"email":"sara@example.com","kind":"chocolate"}`))
	r.RemoteAddr = "192.0.2.31:1234"
	handlePaymentClaimCreate(rec, r)
	if d := decodeBody(t, rec); d["claim"].(map[string]any)["status"] != "pending" {
		t.Fatalf("second claim must stay pending: %v", d)
	}
}
