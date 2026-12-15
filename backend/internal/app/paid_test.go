package app

import "testing"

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
	if !paidOrderUsable("o1", token, "s1", "chocolate", "guest1") {
		t.Fatal("claimed order should be usable")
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
