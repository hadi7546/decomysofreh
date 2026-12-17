package app

import "testing"

// Tickets opened before 2026-12-17 Tehran are archived at startup and
// hidden from the admin list; today's stay. A user follow-up on an
// archived ticket brings it back. Nothing is deleted.
func TestArchiveOldTickets(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = sqldb.Close(); _ = sqldbRead.Close() }()
	exec := func(q string, args ...any) {
		if _, err := sqldb.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO contact (id, contact, message, created_at, sender_hash) VALUES ('old','a','old',1797452999999,'hash-old')")
	exec("INSERT INTO contact (id, contact, message, created_at, sender_hash) VALUES ('today','b','new',1797453000000,'hash-new')")
	// Simulate the next startup's archive pass.
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	admin := listContacts(10)
	if len(admin) != 1 || admin[0].ID != "today" {
		t.Fatalf("admin list = %+v, want only today's ticket", admin)
	}
	var total int
	if err := sqldb.QueryRow("SELECT COUNT(*) FROM contact").Scan(&total); err != nil || total != 2 {
		t.Fatalf("rows = %d err=%v, want 2 (no deletion)", total, err)
	}
	if got := addTicketMessage("old", "hash-old", "still here"); got != ticketMsgOK {
		t.Fatalf("follow-up = %d, want OK", got)
	}
	if admin = listContacts(10); len(admin) != 2 {
		t.Fatalf("after follow-up admin list = %d, want 2", len(admin))
	}
}
