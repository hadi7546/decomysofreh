package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPaidOrderConsumeOnce(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()

	token := "test-token"
	_, err := sqldb.Exec("INSERT INTO paid_order (id, code, token_hash, sofreh_id, group_id, kind, amount, guest_hash, status, created_at) VALUES ('o1','YL-ABC123',?,'s1','s1','chocolate',10000,'guest1','pending',1)", hashToken(token))
	if err != nil {
		t.Fatal(err)
	}
	if paidOrderUsable("o1", token, "s1", "chocolate", "guest1") {
		t.Fatal("pending order must not be usable")
	}
	if _, err := sqldb.Exec("UPDATE paid_order SET status='claimed' WHERE id='o1'"); err != nil {
		t.Fatal(err)
	}
	if paidOrderUsable("o1", token, "s1", "chocolate", "guest1") {
		t.Fatal("claimed order must not be usable before verification")
	}
	if consumePaidOrder("o1", token, "s1", "chocolate", "guest1", "itemX") {
		t.Fatal("claimed order must not be consumed before verification")
	}
	if _, err := sqldb.Exec("UPDATE paid_order SET status='verified' WHERE id='o1'"); err != nil {
		t.Fatal(err)
	}
	if !paidOrderUsable("o1", token, "s1", "chocolate", "guest1") {
		t.Fatal("verified order should be usable")
	}
	if paidOrderUsable("o1", token, "s1", "pinecone", "guest1") {
		t.Fatal("wrong kind must not be usable")
	}
	if paidOrderUsable("o1", "wrong", "s1", "chocolate", "guest1") {
		t.Fatal("wrong token must not be usable")
	}
	if !consumePaidOrder("o1", token, "s1", "chocolate", "guest1", "item1") {
		t.Fatal("consume failed")
	}
	if consumePaidOrder("o1", token, "s1", "chocolate", "guest1", "item2") {
		t.Fatal("order consumed twice")
	}
	if p := paidItemPrices(); p["chocolate"] != 50000 || p["pinecone"] != 100000 || p["flowerpot"] != 75000 || p["beetroot"] != 50000 || p["teaglass"] != 75000 || p["tangerine"] != 50000 {
		t.Fatalf("unexpected default prices: %v", p)
	}
	setSetting("paid_item_prices", `{"chocolate":123000,"unknown":1}`)
	if p := paidItemPrices(); p["chocolate"] != 123000 || p["flowerpot"] != 75000 || p["pinecone"] != 100000 {
		t.Fatalf("admin override not applied cleanly: %v", p)
	}
}

func TestPaidAdminTestMode(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()

	guest := &http.Request{Header: http.Header{}}
	admin := &http.Request{Header: http.Header{}}
	admin.AddCookie(&http.Cookie{Name: adminCookie, Value: newAdminSession()})

	// Admin always sees paid items and places them free; guests only
	// when the public toggle is on.
	if paidItemsEnabled() {
		t.Fatal("public paid toggle must default off")
	}
	if paidVisibleForSofreh(guest, "s-other") {
		t.Fatal("guest must not see paid items while public toggle off")
	}
	if !paidVisibleForSofreh(admin, "s-other") || paidTestModeFor(admin) {
		t.Fatal("admin must see paid items free")
	}
	setSetting("paid_items_enabled", "1")
	if !paidVisibleForSofreh(guest, "s-other") {
		t.Fatal("public toggle on must show paid items to everyone")
	}
}

func TestDarametPayURL(t *testing.T) {
	got := darametPayURL(20000, "YL-ABC123")
	want := "https://daramet.com/decomysofreh?webintent&donate=20000&message=YL-ABC123"
	if got != want {
		t.Fatalf("got %s want %s", got, want)
	}
}

func TestPaidToggleOffClosesEverySofreh(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	for _, q := range []string{
		"INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, username) VALUES ('s-taha','s','h','طاها','toranj',1,'s-taha',0,'TaHa.')",
		"INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('s-taha-p1','s','h','طاها','toranj',2,'s-taha',1)",
		"INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, username) VALUES ('s-other','s','h','دیگری','toranj',1,'s-other',0,'someone')",
		"INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, username) VALUES ('s-nodot','s','h','طاها','toranj',1,'s-nodot',0,'taha')",
	} {
		if _, err := sqldb.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	guest := &http.Request{Header: http.Header{}}
	if paidItemsEnabled() {
		t.Fatal("public paid toggle must default off")
	}
	if paidVisibleForSofreh(guest, "s-taha") || paidVisibleForSofreh(guest, "s-taha-p1") {
		t.Fatal("toggle off must close paid on every sofreh, pilot included")
	}
	if paidVisibleForSofreh(guest, "s-other") {
		t.Fatal("paid must stay off for other sofrehs")
	}
	if paidVisibleForSofreh(guest, "s-nodot") {
		t.Fatal("paid must stay off for taha without the dot too")
	}
}

func TestPaidAdminViews(t *testing.T) {
	setupTicketTest(t)
	session := newAdminSession()
	for _, tc := range []struct {
		view                                string
		orders, activity, placements, gifts bool
	}{
		{"", true, true, true, true},
		{"payments", true, true, false, false},
		{"buyers", true, false, true, false},
		{"placements", false, false, true, false},
	} {
		req := httptest.NewRequest("GET", "/api/admin/paid-orders?view="+tc.view, nil)
		req.AddCookie(&http.Cookie{Name: adminCookie, Value: session})
		rec := httptest.NewRecorder()
		handleAdminPaidOrders(rec, req)
		var fields map[string]json.RawMessage
		if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &fields) != nil {
			t.Fatal(rec.Code, rec.Body.String())
		}
		for key, want := range map[string]bool{"orders": tc.orders, "activity": tc.activity, "placements": tc.placements, "gifts": tc.gifts} {
			if _, got := fields[key]; got != want {
				t.Errorf("%q %s present=%v", tc.view, key, got)
			}
		}
	}
}
