package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPurchaseClaimRegisterApproveGift(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	// Production disables the three newest paid items in the guest
	// picker; the purchase form still offers all six paid kinds.
	setSetting("item_config", `{"beetroot":{"enabled":false},"teaglass":{"enabled":false},"tangerine":{"enabled":false}}`)
	if items := purchaseItems(); len(items) != 6 {
		t.Fatalf("purchase items %+v, want all 6 paid kinds", items)
	}

	// Register a purchase from /contact: item must be a paid kind,
	// and the amount snapshots the current price.
	body := `{"name":"سارا","email":"Sara@Example.com","kind":"flowerpot","note":"کد YL-ABC123 ساعت ۱۰"}`
	req := httptest.NewRequest("POST", "/api/purchase-claims", strings.NewReader(body))
	req.RemoteAddr = "10.0.0.1:1234"
	rec := httptest.NewRecorder()
	handlePurchaseClaimCreate(rec, req)
	if rec.Code != 200 {
		t.Fatalf("create status %d body %s", rec.Code, rec.Body.String())
	}
	var created struct {
		OK    bool         `json:"ok"`
		Claim paymentClaim `json:"claim"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil || !created.OK {
		t.Fatalf("create body %s err %v", rec.Body.String(), err)
	}
	if created.Claim.Status != "pending" || created.Claim.Kind != "flowerpot" || created.Claim.Amount != 75000 || created.Claim.Email != "sara@example.com" {
		t.Fatalf("unexpected claim %+v", created.Claim)
	}
	var cookie *http.Cookie
	for _, c := range rec.Result().Cookies() {
		if c.Name == contactCookie {
			cookie = c
		}
	}
	if cookie == nil {
		t.Fatal("contact cookie not set")
	}

	// Same browser + email + item again: duplicate, no second row.
	req2 := httptest.NewRequest("POST", "/api/purchase-claims", strings.NewReader(body))
	req2.RemoteAddr = "10.0.0.2:1234"
	req2.AddCookie(cookie)
	rec2 := httptest.NewRecorder()
	handlePurchaseClaimCreate(rec2, req2)
	var dup struct {
		Duplicate bool `json:"duplicate"`
	}
	_ = json.Unmarshal(rec2.Body.Bytes(), &dup)
	if rec2.Code != 200 || !dup.Duplicate {
		t.Fatalf("duplicate status %d body %s", rec2.Code, rec2.Body.String())
	}
	var n int
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM payment_claim").Scan(&n)
	if n != 1 {
		t.Fatalf("claims = %d, want 1", n)
	}

	// Non-paid / unknown items are refused.
	for _, kind := range []string{"candle", ""} {
		badReq := httptest.NewRequest("POST", "/api/purchase-claims",
			strings.NewReader(`{"name":"x","email":"x@example.com","kind":"`+kind+`"}`))
		badReq.RemoteAddr = "10.0.0.3:1234"
		badRec := httptest.NewRecorder()
		handlePurchaseClaimCreate(badRec, badReq)
		if badRec.Code != 400 {
			t.Fatalf("kind %q status %d, want 400", kind, badRec.Code)
		}
	}

	// Own list before approval: pending, no gift link yet. A stranger
	// browser sees no claims.
	own := ownPurchaseClaims(hashToken(cookie.Value))
	if len(own) != 1 || own[0].GiftLink != "" {
		t.Fatalf("own before approve %+v", own)
	}
	if got := ownPurchaseClaims(hashToken("someone-else")); len(got) != 0 {
		t.Fatalf("stranger claims %+v", got)
	}

	// Admin queue needs a session; with one it lists the pending claim.
	adminReq := httptest.NewRequest("GET", "/api/admin/payment-claims", nil)
	adminRec := httptest.NewRecorder()
	handleAdminPaymentClaims(adminRec, adminReq)
	if adminRec.Code != 404 {
		t.Fatalf("unauth admin list %d, want 404", adminRec.Code)
	}
	admin := newAdminSession()
	adminReq.AddCookie(&http.Cookie{Name: adminCookie, Value: admin})
	adminRec = httptest.NewRecorder()
	handleAdminPaymentClaims(adminRec, adminReq)
	if adminRec.Code != 200 || !strings.Contains(adminRec.Body.String(), `"pending":1`) {
		t.Fatalf("admin list %d %s", adminRec.Code, adminRec.Body.String())
	}
	if strings.Contains(adminRec.Body.String(), "giftLink") {
		t.Fatalf("admin list must not carry gift link: %s", adminRec.Body.String())
	}

	// Approve: mints exactly one gift link for the selected item, and
	// the buyer sees it on their own list.
	approve := func() *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/api/admin/payment-claims",
			strings.NewReader(`{"id":"`+created.Claim.ID+`","action":"approve"}`))
		r.AddCookie(&http.Cookie{Name: adminCookie, Value: admin})
		w := httptest.NewRecorder()
		handleAdminPaymentClaimAction(w, r)
		return w
	}
	if w := approve(); w.Code != 200 {
		t.Fatalf("approve %d %s", w.Code, w.Body.String())
	}
	if w := approve(); w.Code != 409 {
		t.Fatalf("second approve %d, want 409", w.Code)
	}
	own = ownPurchaseClaims(hashToken(cookie.Value))
	if len(own) != 1 || own[0].Status != "approved" || !strings.HasPrefix(own[0].GiftLink, "/gift/") {
		t.Fatalf("own after approve %+v", own)
	}
	token := strings.TrimPrefix(own[0].GiftLink, "/gift/")
	g := lookupGift(token)
	if g == nil || g.Kind != "flowerpot" || g.Status != "open" {
		t.Fatalf("gift %+v", g)
	}
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM gift_link").Scan(&n)
	if n != 1 {
		t.Fatalf("gift links = %d, want 1", n)
	}

	// A disabled paid kind can still be registered (its gift link
	// places it; placement bypasses the picker disable for gifts).
	disReq := httptest.NewRequest("POST", "/api/purchase-claims",
		strings.NewReader(`{"name":"علی","email":"ali@example.com","kind":"beetroot"}`))
	disReq.RemoteAddr = "10.0.0.4:1234"
	disRec := httptest.NewRecorder()
	handlePurchaseClaimCreate(disRec, disReq)
	if disRec.Code != 200 || !strings.Contains(disRec.Body.String(), `"kind":"beetroot"`) ||
		!strings.Contains(disRec.Body.String(), `"amount":50000`) {
		t.Fatalf("disabled kind register %d %s", disRec.Code, disRec.Body.String())
	}
}

func TestPurchaseClaimReject(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	ensurePaymentClaimSchema()
	if _, err := sqldb.Exec(`INSERT INTO payment_claim
		(id, token_hash, sender_hash, name, email, amount, kind, status, created_at)
		VALUES ('c1','h','sender1','علی','ali@example.com',50000,'chocolate','pending',1)`); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", "/api/admin/payment-claims", strings.NewReader(`{"id":"c1","action":"reject"}`))
	r.AddCookie(&http.Cookie{Name: adminCookie, Value: newAdminSession()})
	w := httptest.NewRecorder()
	handleAdminPaymentClaimAction(w, r)
	if w.Code != 200 {
		t.Fatalf("reject %d %s", w.Code, w.Body.String())
	}
	own := ownPurchaseClaims("sender1")
	if len(own) != 1 || own[0].Status != "rejected" || own[0].GiftLink != "" {
		t.Fatalf("own after reject %+v", own)
	}
	var n int
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM gift_link").Scan(&n)
	if n != 0 {
		t.Fatalf("rejected claim minted %d gifts", n)
	}
}
