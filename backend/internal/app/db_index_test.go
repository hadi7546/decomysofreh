package app

import (
	"strings"
	"testing"
)

// Regression for 2026-12-17: admin placements share a guest_hash, so a
// full unique index on (sofreh_id, guest_hash) can never be created
// once they exist. Startup used to create that full index first and
// only then swap it for the partial one, so if the process died
// between DROP and CREATE (auto-deploy rollback), every later start
// died on the full index and the backend crash-looped. Startup must
// recover from a missing index and keep the partial index as-is.
func TestOpenDBRecoversMissingItemGuestIndexWithAdminDuplicates(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	exec := func(q string) {
		t.Helper()
		if _, err := sqldb.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('p0','s','h','هانی','toranj',1,'p0',0)")
	// Two admin items with the same guest_hash: legal, and fatal to a
	// full unique index.
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash, admin_item) VALUES ('a0','p0','an',0.5,0.5,'g','',1,'admin',1)")
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash, admin_item) VALUES ('a1','p0','an',0.5,0.5,'g','',2,'admin',1)")

	indexSQL := func() string {
		t.Helper()
		var s string
		if err := sqldb.QueryRow("SELECT sql FROM sqlite_master WHERE type='index' AND name='item_guest'").Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	if got := indexSQL(); !strings.Contains(got, "admin_item") {
		t.Fatalf("item_guest = %q, want partial index", got)
	}

	// Simulate the crash window: index dropped, process killed.
	exec("DROP INDEX item_guest")
	sqldb.Close()
	sqldbRead.Close()
	if err := openDB(); err != nil {
		t.Fatalf("reopen with missing index: %v", err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	if got := indexSQL(); !strings.Contains(got, "admin_item") {
		t.Fatalf("after recovery item_guest = %q, want partial index", got)
	}

	// One regular guest item per sofreh is still enforced.
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash, admin_item) VALUES ('g0','p0','an',0.5,0.5,'g','',3,'mine',0)")
	if _, err := sqldb.Exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash, admin_item) VALUES ('g1','p0','an',0.5,0.5,'g','',4,'mine',0)"); err == nil {
		t.Fatal("second guest item with same guest_hash was allowed")
	}
}
