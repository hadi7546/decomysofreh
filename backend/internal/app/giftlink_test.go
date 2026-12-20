package app

import (
	"net/http/httptest"
	"strings"
	"testing"
)

// Dynamic gift link: unique per verified Plus order, hashed at rest,
// bound to item + sofreh group, rotating, single-use, expiring.
func TestDynamicGiftLinkLifecycle(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	ensureGiftSchema()

	for _, id := range []string{"s1", "s2"} {
		if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES (?,'s','h','طاها','toranj',1,?,0)", id, id); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := sqldb.Exec(`INSERT INTO paid_order
		(id, code, token_hash, sofreh_id, group_id, kind, amount, guest_hash, status, created_at, channel)
		VALUES ('o1','YL-TEST01',?,'s1','s1','chocolate',50000,'gh','verified',1,'plus')`, hashToken("order-token")); err != nil {
		t.Fatal(err)
	}

	token, expires, ok := issueGiftLinkForOrder("o1")
	if !ok || token == "" || expires == nil || *expires <= nowMs() {
		t.Fatalf("issue = %q %v %v", token, expires, ok)
	}
	g := lookupGift(token)
	if g == nil || g.Status != "open" || g.Kind != "chocolate" || g.TargetGroupID != "s1" || g.OrderID != "o1" {
		t.Fatalf("lookup = %+v", g)
	}
	// Stored hashed, never plaintext.
	var stored string
	var hashed int
	if err := sqldbRead.QueryRow("SELECT token, token_hashed FROM gift_link WHERE order_id='o1'").Scan(&stored, &hashed); err != nil {
		t.Fatal(err)
	}
	if stored == token || stored != hashToken(token) || hashed != 1 {
		t.Fatalf("token not hashed at rest: %q %d", stored, hashed)
	}
	if giftLinkStatusForOrder("o1") != "open" {
		t.Fatal("status should be open")
	}

	// Rotation kills the old link.
	token2, _, ok := issueGiftLinkForOrder("o1")
	if !ok || token2 == token {
		t.Fatal("rotation failed")
	}
	if lookupGift(token) != nil {
		t.Fatal("old token must be dead after rotation")
	}
	g = lookupGift(token2)
	if g == nil || g.Status != "open" {
		t.Fatalf("rotated lookup = %+v", g)
	}

	// Consume once: order redeemed, link used, no re-issue.
	if !consumeGift(g.ID, "item1", "s1", "تست") {
		t.Fatal("consume failed")
	}
	if consumeGift(g.ID, "item2", "s1", "تست") {
		t.Fatal("second consume must fail")
	}
	var status string
	if err := sqldbRead.QueryRow("SELECT status FROM paid_order WHERE id='o1'").Scan(&status); err != nil || status != "redeemed" {
		t.Fatalf("order status = %q %v", status, err)
	}
	if lookupGift(token2).Status != "used" || giftLinkStatusForOrder("o1") != "used" {
		t.Fatal("link should be used")
	}
	if _, _, ok := issueGiftLinkForOrder("o1"); ok {
		t.Fatal("redeemed order must not get a new link")
	}

	// Unverified orders get no link; expired links report expired.
	if _, err := sqldb.Exec(`INSERT INTO paid_order
		(id, code, token_hash, sofreh_id, group_id, kind, amount, guest_hash, status, created_at, channel)
		VALUES ('o2','YL-TEST02',?,'s1','s1','flowerpot',75000,'gh','pending',1,'plus')`, hashToken("t2")); err != nil {
		t.Fatal(err)
	}
	if _, _, ok := issueGiftLinkForOrder("o2"); ok {
		t.Fatal("pending order must not get a link")
	}
	if _, err := sqldb.Exec("UPDATE paid_order SET status='verified' WHERE id='o2'"); err != nil {
		t.Fatal(err)
	}
	tok3, _, ok := issueGiftLinkForOrder("o2")
	if !ok {
		t.Fatal("issue o2 failed")
	}
	if _, err := sqldb.Exec("UPDATE gift_link SET expires_at=? WHERE order_id='o2'", nowMs()-1000); err != nil {
		t.Fatal(err)
	}
	if lookupGift(tok3).Status != "expired" || giftLinkStatusForOrder("o2") != "expired" {
		t.Fatal("link should be expired")
	}
	if giftError("expired") == "" {
		t.Fatal("expired needs a Persian message")
	}
}

// Snow gift: admin link kind 'snow' redeems onto a sofreh chain-wide,
// once; a sofreh that already has snow does not burn the gift.
func TestSnowGiftRedeem(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	ensureGiftSchema()
	for _, id := range []string{"s1", "s2"} {
		if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES (?,'s','h','هادی','toranj',1,?,0)", id, id); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := sqldb.Exec("INSERT INTO gift_link (id, token, kind, note, created_at) VALUES ('g1','snowtok','snow','',1)"); err != nil {
		t.Fatal(err)
	}
	redeem := func(token, sofrehID string) int {
		req := httptest.NewRequest("POST", "/api/gift/"+token+"/redeem", strings.NewReader(`{"sofrehId":"`+sofrehID+`"}`))
		req.SetPathValue("token", token)
		rec := httptest.NewRecorder()
		handleGiftRedeem(rec, req)
		return rec.Code
	}
	if code := redeem("snowtok", "s1"); code != 200 {
		t.Fatalf("redeem = %d", code)
	}
	var paid, enabled int
	if err := sqldbRead.QueryRow("SELECT snow_paid, snow_enabled FROM sofreh WHERE id='s1'").Scan(&paid, &enabled); err != nil || paid != 1 || enabled != 1 {
		t.Fatalf("snow flags = %d %d %v", paid, enabled, err)
	}
	if lookupGift("snowtok").Status != "used" {
		t.Fatal("gift should be used")
	}
	if code := redeem("snowtok", "s2"); code != 410 {
		t.Fatalf("second redeem = %d", code)
	}
	// Already-snow sofreh keeps the gift open.
	if _, err := sqldb.Exec("INSERT INTO gift_link (id, token, kind, note, created_at) VALUES ('g2','snowtok2','snow','',1)"); err != nil {
		t.Fatal(err)
	}
	if code := redeem("snowtok2", "s1"); code != 409 {
		t.Fatalf("already-snow redeem = %d", code)
	}
	if lookupGift("snowtok2").Status != "open" {
		t.Fatal("gift must stay open for another sofreh")
	}
	if code := redeem("snowtok2", "s2"); code != 200 {
		t.Fatalf("redeem on s2 = %d", code)
	}
	// Item gifts cannot redeem here.
	if _, err := sqldb.Exec("INSERT INTO gift_link (id, token, kind, note, created_at) VALUES ('g3','itemtok','chocolate','',1)"); err != nil {
		t.Fatal(err)
	}
	if code := redeem("itemtok", "s2"); code != 400 {
		t.Fatalf("item redeem = %d", code)
	}
}

// Cat gift: same redeem path as snow, activates cat chain-wide once.
func TestCatGiftRedeem(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	ensureGiftSchema()
	if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('s1','s','h','هادی','toranj',1,'s1',0)"); err != nil {
		t.Fatal(err)
	}
	if _, err := sqldb.Exec("INSERT INTO gift_link (id, token, kind, note, created_at) VALUES ('g1','cattok','cat','',1)"); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("POST", "/api/gift/cattok/redeem", strings.NewReader(`{"sofrehId":"s1"}`))
	req.SetPathValue("token", "cattok")
	rec := httptest.NewRecorder()
	handleGiftRedeem(rec, req)
	if rec.Code != 200 {
		t.Fatalf("cat redeem = %d %s", rec.Code, rec.Body.String())
	}
	var paid, enabled int
	if err := sqldbRead.QueryRow("SELECT cat_paid, cat FROM sofreh WHERE id='s1'").Scan(&paid, &enabled); err != nil || paid != 1 || enabled != 1 {
		t.Fatalf("cat flags = %d %d %v", paid, enabled, err)
	}
	if lookupGift("cattok").Status != "used" {
		t.Fatal("cat gift should be used")
	}
}
