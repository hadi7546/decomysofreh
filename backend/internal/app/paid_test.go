package app

import (
	"net/http"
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
	if p := paidItemPrices(); p["chocolate"] != 50000 || p["pinecone"] != 100000 || p["flowerpot"] != 75000 {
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
	if paidVisibleFor(guest) {
		t.Fatal("guest must not see paid items while public toggle off")
	}
	if !paidVisibleFor(admin) || paidTestModeFor(admin) {
		t.Fatal("admin must see paid items free")
	}
	setSetting("paid_items_enabled", "1")
	if !paidVisibleFor(guest) {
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
