package app

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Snow is a paid owner extra: unpaid sofrehs never render it, the
// toggle is rejected before purchase, a verified Daramet snow order
// grants it chain-wide, and the owner can then toggle it off/on.
func TestPaidSnowEffect(t *testing.T) {
	setupTicketTest(t)
	setSetting("paid_items_enabled", "1")
	_, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, pub_key, username) VALUES ('p0','s','h','Hadi','toranj',1,'p0',0,'pk','hadi_2026'),('p1','s','h','Hadi','toranj',2,'p0',1,'pk',NULL)")
	if err != nil {
		t.Fatal(err)
	}
	if s := getSofreh("p0"); s == nil || s.Snow || s.SnowPaid {
		t.Fatalf("unpaid snow = %+v", s)
	}
	token := newSession("p0")
	post := func(path, body, tok string, h func(http.ResponseWriter, *http.Request)) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", path, strings.NewReader(body))
		req.SetPathValue("id", "p0")
		if tok != "" {
			req.AddCookie(&http.Cookie{Name: ownerCookie, Value: tok})
		}
		rec := httptest.NewRecorder()
		h(rec, req)
		return rec
	}
	// Toggle before purchase: rejected.
	if rec := post("/api/sofreh/p0/owner/snow", `{"enabled":true}`, token, handleOwnerSnow); rec.Code != 403 {
		t.Fatalf("unpaid toggle status %d", rec.Code)
	}
	// Order without session: rejected.
	if rec := post("/api/sofreh/p0/owner/snow-order", ``, "", handleOwnerSnowOrder); rec.Code != 401 {
		t.Fatalf("unauth order status %d", rec.Code)
	}
	// Owner creates a 150,000 Toman snow order.
	rec := post("/api/sofreh/p0/owner/snow-order", ``, token, handleOwnerSnowOrder)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"amount":150000`) || !strings.Contains(rec.Body.String(), `"kind":"snow"`) {
		t.Fatalf("snow order = %d %s", rec.Code, rec.Body.String())
	}
	var orderID string
	if err := sqldbRead.QueryRow("SELECT id FROM paid_order WHERE kind='snow'").Scan(&orderID); err != nil {
		t.Fatal(err)
	}
	// Still unpaid until Daramet verification.
	if s := getSofreh("p0"); s.Snow {
		t.Fatal("snow before verification")
	}
	// Verification (Daramet match / admin) grants snow chain-wide.
	if _, err := sqldb.Exec("UPDATE paid_order SET status='verified' WHERE id=?", orderID); err != nil {
		t.Fatal(err)
	}
	applyVerifiedOrder(orderID)
	for _, pid := range []string{"p0", "p1"} {
		if s := getSofreh(pid); s == nil || !s.Snow || !s.SnowPaid || !s.SnowEnabled {
			t.Fatalf("page %s snow = %+v", pid, s)
		}
	}
	var status string
	_ = sqldbRead.QueryRow("SELECT status FROM paid_order WHERE id=?", orderID).Scan(&status)
	if status != "used" {
		t.Fatalf("snow order status %s", status)
	}
	// Admin snow sales block counts the spent order as sold.
	sales := snowSales()
	if sales["total"] != int64(1) || sales["sold"] != int64(1) || sales["revenue"] != int64(150000) || sales["activeSofrehs"] != int64(1) {
		t.Fatalf("snow sales = %+v", sales)
	}
	if orders, ok := sales["orders"].([]snowOrder); !ok || len(orders) != 1 || orders[0].SofrehName != "Hadi" || orders[0].Username == nil || *orders[0].Username != "hadi_2026" {
		t.Fatalf("snow sales orders = %+v", sales["orders"])
	}
	// Owner toggles off and back on.
	if rec := post("/api/sofreh/p0/owner/snow", `{"enabled":false}`, token, handleOwnerSnow); rec.Code != 200 {
		t.Fatalf("toggle off %d %s", rec.Code, rec.Body.String())
	}
	if s := getSofreh("p1"); s.Snow || !s.SnowPaid {
		t.Fatalf("after off = %+v", s)
	}
	if rec := post("/api/sofreh/p0/owner/snow", `{"enabled":true}`, token, handleOwnerSnow); rec.Code != 200 {
		t.Fatalf("toggle on %d", rec.Code)
	}
	if s := getSofreh("p0"); !s.Snow {
		t.Fatal("snow after toggle on")
	}
	// Continuation inherits paid snow.
	pages := sofrehPages("p0")
	contID, err := createContinuation(pages[len(pages)-1])
	if err != nil {
		t.Fatal(err)
	}
	if s := getSofreh(contID); s == nil || !s.Snow {
		t.Fatalf("continuation snow = %+v", s)
	}
	// Buying again is a no-op success, not a second charge.
	if rec := post("/api/sofreh/p0/owner/snow-order", ``, token, handleOwnerSnowOrder); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"snowPaid":true`) {
		t.Fatalf("rebuy = %d %s", rec.Code, rec.Body.String())
	}
}
