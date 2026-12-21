package app

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Bundle: one 250,000 Toman order grants snow and cat together.
func TestPaidDecorBundle(t *testing.T) {
	setupTicketTest(t)
	setSetting("paid_items_enabled", "1")
	if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, pub_key, username) VALUES ('p0','s','h','Hadi','toranj',1,'p0',0,'pk','hadi_2026'),('p1','s','h','Hadi','toranj',2,'p0',1,'pk',NULL)"); err != nil {
		t.Fatal(err)
	}
	token := newToken()
	if _, err := sqldb.Exec("INSERT INTO session (token_hash, sofreh_id, expires_at) VALUES (?, 'p0', ?)", hashToken(token), nowMs()+3600000); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("POST", "/api/sofreh/p0/owner/bundle-order", strings.NewReader(""))
	req.SetPathValue("id", "p0")
	req.AddCookie(&http.Cookie{Name: ownerCookie, Value: token})
	rec := httptest.NewRecorder()
	handleOwnerBundleOrder(rec, req)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"amount":250000`) || !strings.Contains(rec.Body.String(), `"kind":"bundle"`) {
		t.Fatalf("bundle order = %d %s", rec.Code, rec.Body.String())
	}
	var orderID string
	if err := sqldbRead.QueryRow("SELECT id FROM paid_order WHERE kind='bundle'").Scan(&orderID); err != nil {
		t.Fatal(err)
	}
	if s := getSofreh("p0"); s.SnowPaid || s.CatPaid {
		t.Fatal("bundle granted before verification")
	}
	if _, err := sqldb.Exec("UPDATE paid_order SET status='verified' WHERE id=?", orderID); err != nil {
		t.Fatal(err)
	}
	applyVerifiedOrder(orderID)
	for _, pid := range []string{"p0", "p1"} {
		if s := getSofreh(pid); s == nil || !s.SnowPaid || !s.SnowEnabled || !s.CatPaid || !s.Cat {
			t.Fatalf("page %s bundle = %+v", pid, s)
		}
	}
	var status string
	_ = sqldbRead.QueryRow("SELECT status FROM paid_order WHERE id=?", orderID).Scan(&status)
	if status != "used" {
		t.Fatalf("bundle order status %s", status)
	}
	if !stalePaidOrder(bundleKind, 350000) || stalePaidOrder(bundleKind, bundlePrice) {
		t.Fatal("bundle stale price check")
	}
}
