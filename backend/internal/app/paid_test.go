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
	if paidItems["chocolate"] != 10000 || paidItems["pinecone"] != 20000 || paidItems["flowerpot"] != 30000 {
		t.Fatal("prices changed")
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

	// Public toggle off, test mode on by default: only the admin sees
	// paid items, and placement needs a real order (test mode).
	if paidItemsEnabled() {
		t.Fatal("public paid toggle must default off")
	}
	if !paidAdminTestEnabled() {
		t.Fatal("admin test mode must default on")
	}
	if paidVisibleFor(guest) {
		t.Fatal("guest must not see paid items in test mode")
	}
	if !paidVisibleFor(admin) || !paidTestModeFor(admin) {
		t.Fatal("admin must see paid items in test mode")
	}
	// Turning test mode off hides them from the admin too.
	setSetting("paid_items_admin_test_enabled", "0")
	if paidVisibleFor(admin) || paidTestModeFor(admin) {
		t.Fatal("test mode off must hide paid items from admin")
	}
	// Public toggle on: everyone sees them, no test mode.
	setSetting("paid_items_enabled", "1")
	if !paidVisibleFor(guest) || paidTestModeFor(admin) {
		t.Fatal("public toggle on must show paid items to everyone")
	}
}

func TestDarametPayURL(t *testing.T) {
	got := darametPayURL(20000, "YL-ABC123")
	want := "https://daramet.com/decomysofreh?amount=20000&message=YL-ABC123"
	if got != want {
		t.Fatalf("got %s want %s", got, want)
	}
}
