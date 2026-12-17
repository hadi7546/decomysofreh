package app

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPaymentClaimEmailOnlyApproveReject(t *testing.T) {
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
	if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('s1','s','h','طاها','toranj',1,'s1',0)"); err != nil {
		t.Fatal(err)
	}
	orderToken := "order-token-123"
	if _, err := sqldb.Exec(`INSERT INTO paid_order
		(id, code, token_hash, sofreh_id, group_id, kind, amount, guest_hash, status, created_at, channel)
		VALUES ('o1','YL-TEST01',?,'s1','s1','chocolate',50000,'g1','pending',?,'plus')`,
		hashToken(orderToken), nowMs()); err != nil {
		t.Fatal(err)
	}

	// Bad email rejected.
	rec := httptest.NewRecorder()
	r := httptest.NewRequest("POST", "/api/payment-claims", strings.NewReader(`{"email":"0912"}`))
	r.RemoteAddr = "192.0.2.20:1234"
	handlePaymentClaimCreate(rec, r)
	if rec.Code != 400 {
		t.Fatalf("bad email = %d", rec.Code)
	}

	// Email only + order context creates pending claim.
	rec = httptest.NewRecorder()
	r = httptest.NewRequest("POST", "/api/payment-claims",
		strings.NewReader(`{"email":"Sara@Example.com","orderId":"o1","token":"`+orderToken+`"}`))
	r.RemoteAddr = "192.0.2.20:1234"
	handlePaymentClaimCreate(rec, r)
	if rec.Code != 200 {
		t.Fatalf("create = %d %s", rec.Code, rec.Body.String())
	}
	d := decodeBody(t, rec)
	claim := d["claim"].(map[string]any)
	claimID, claimToken := claim["id"].(string), d["token"].(string)
	if claim["email"] != "sara@example.com" || claim["kind"] != "chocolate" || claim["status"] != "pending" {
		t.Fatalf("claim = %+v", claim)
	}
	var orderStatus string
	_ = sqldbRead.QueryRow("SELECT status FROM paid_order WHERE id='o1'").Scan(&orderStatus)
	if orderStatus != "manual_review" {
		t.Fatalf("order status = %s", orderStatus)
	}

	// Admin approve needs a session; mint one directly.
	adminToken := "admin-token-123"
	if _, err := sqldb.Exec("INSERT INTO admin_session (token_hash, expires_at) VALUES (?, ?)",
		hashToken(adminToken), nowMs()+3600000); err != nil {
		t.Fatal(err)
	}
	adminReq := func(body string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		r := httptest.NewRequest("POST", "/api/admin/payment-claims", strings.NewReader(body))
		r.AddCookie(&http.Cookie{Name: adminCookie, Value: adminToken})
		handleAdminPaymentClaimAction(rec, r)
		return rec
	}
	if rec := adminReq(`{"id":"` + claimID + `","action":"approve"}`); rec.Code != 200 {
		t.Fatalf("approve = %d %s", rec.Code, rec.Body.String())
	}
	_ = sqldbRead.QueryRow("SELECT status FROM paid_order WHERE id='o1'").Scan(&orderStatus)
	if orderStatus != "verified" {
		t.Fatalf("order after approve = %s", orderStatus)
	}

	// Buyer polls and gets the dynamic gift link.
	rec = httptest.NewRecorder()
	r = httptest.NewRequest("GET", "/api/payment-claims/"+claimID+"?token="+claimToken, nil)
	r.SetPathValue("id", claimID)
	handlePaymentClaimStatus(rec, r)
	d = decodeBody(t, rec)
	if rec.Code != 200 || d["giftLink"] == nil || !strings.HasPrefix(d["giftLink"].(string), "/gift/") {
		t.Fatalf("status = %d %+v", rec.Code, d)
	}

	// Second claim, rejected.
	rec = httptest.NewRecorder()
	r = httptest.NewRequest("POST", "/api/payment-claims", strings.NewReader(`{"email":"x@example.com","kind":"flowerpot"}`))
	r.RemoteAddr = "192.0.2.21:1234"
	handlePaymentClaimCreate(rec, r)
	d = decodeBody(t, rec)
	id2 := d["claim"].(map[string]any)["id"].(string)
	if rec := adminReq(`{"id":"` + id2 + `","action":"reject"}`); rec.Code != 200 {
		t.Fatalf("reject = %d %s", rec.Code, rec.Body.String())
	}
	if got := getPaymentClaim(id2); got == nil || got.Status != "rejected" {
		t.Fatalf("rejected claim = %+v", got)
	}
}
