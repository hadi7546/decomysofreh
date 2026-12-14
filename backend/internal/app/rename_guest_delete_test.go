package app

import (
	"strings"
	"testing"
)

// Owner rename is chain-wide; a guest deletes only their own item and
// its stored objects are reported for erasure.
func TestRenameAndGuestDelete(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()

	file := strings.Repeat("b", 32)
	audio := strings.Repeat("c", 32)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := sqldb.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('p0','s','h','قدیمی','toranj',1,'p0',0)")
	exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('p1','s','h','قدیمی','toranj',2,'p0',1)")
	exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('x0','s','h','دیگر','toranj',3,'x0',0)")
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash, file_stored, audio_stored) VALUES ('i0','p1','an','0','0','g','',1,'mine',?,?)", file, audio)
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash) VALUES ('i1','p0','an','0','0','g','',2,'theirs')")

	if !renameSofreh("p1", "جدید") {
		t.Fatal("renameSofreh returned false")
	}
	var n int
	if err := sqldb.QueryRow("SELECT count(*) FROM sofreh WHERE id IN ('p0','p1') AND name = 'جدید'").Scan(&n); err != nil || n != 2 {
		t.Fatalf("renamed pages = %d, err %v", n, err)
	}
	if err := sqldb.QueryRow("SELECT count(*) FROM sofreh WHERE id = 'x0' AND name = 'دیگر'").Scan(&n); err != nil || n != 1 {
		t.Fatalf("stranger renamed, n=%d err %v", n, err)
	}
	if renameSofreh("nope", "جدید") {
		t.Fatal("rename of unknown sofreh should fail")
	}

	// Another guest cannot delete it.
	if _, _, found, owned := deleteOwnItem("i0", "theirs"); !found || owned {
		t.Fatalf("foreign delete: found=%v owned=%v", found, owned)
	}
	if err := sqldb.QueryRow("SELECT count(*) FROM item WHERE id = 'i0'").Scan(&n); err != nil || n != 1 {
		t.Fatalf("foreign delete removed item, n=%d", n)
	}
	// Unknown item.
	if _, _, found, _ := deleteOwnItem("nope", "mine"); found {
		t.Fatal("unknown item reported found")
	}
	// The owner guest deletes it; objects come back for erasure.
	sofrehID, objects, found, owned := deleteOwnItem("i0", "mine")
	if !found || !owned || sofrehID != "p1" {
		t.Fatalf("own delete: sofreh=%q found=%v owned=%v", sofrehID, found, owned)
	}
	keys := map[string]bool{}
	for _, o := range objects {
		keys[o.Key] = true
	}
	for _, want := range []string{"files/" + file, "audio/" + audio} {
		if !keys[want] {
			t.Fatalf("objects %v missing %q", keys, want)
		}
	}
	if err := sqldb.QueryRow("SELECT count(*) FROM item WHERE id = 'i0'").Scan(&n); err != nil || n != 0 {
		t.Fatalf("item left after delete, n=%d", n)
	}
	if err := sqldb.QueryRow("SELECT count(*) FROM item WHERE id = 'i1'").Scan(&n); err != nil || n != 1 {
		t.Fatalf("other item touched, n=%d", n)
	}
	// Slot freed: the guest no longer counts as placed on the chain.
	if guestItemInChain("p0", "mine") {
		t.Fatal("guest still counts as placed after delete")
	}
}
