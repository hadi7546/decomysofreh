package app

import (
	"path/filepath"
	"strings"
	"testing"
)

// Owner delete wipes the whole logical sofreh (all pages, items,
// sessions) and reports its stored objects for erasure, while other
// sofrehs and unlinked support messages survive.
func TestDeleteSofrehGroup(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()

	img := strings.Repeat("a", 32) + ".webp"
	file := strings.Repeat("b", 32)
	audio := strings.Repeat("c", 32)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := sqldb.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	// Two pages of one logical sofreh, plus a child and a stranger.
	exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, group_id, page) VALUES ('p0','s','h','n','toranj',?,1,'p0',0)", img)
	exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, group_id, page) VALUES ('p1','s','h','n','toranj',?,2,'p0',1)", img)
	exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, referrer_id) VALUES ('kid','s','h','k','toranj',3,'kid',0,'p0')")
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, file_stored, audio_stored) VALUES ('i0','p0','an','0','0','g','',1,?,?)", file, audio)
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at) VALUES ('i1','p1','an','0','0','g','',2)")
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at) VALUES ('i2','kid','an','0','0','g','',3)")
	exec("INSERT INTO session (token_hash, sofreh_id, expires_at) VALUES ('t0','p0',9999999999999)")
	exec("INSERT INTO contact (id, contact, message, created_at, sofreh_id) VALUES ('c0','x','m',1,'p1')")

	objects, ok := deleteSofrehGroup("p1")
	if !ok {
		t.Fatal("deleteSofrehGroup returned not ok")
	}
	keys := map[string]bool{}
	for _, o := range objects {
		keys[o.Key] = true
		if !strings.HasPrefix(o.Local, dataDir+string(filepath.Separator)) {
			t.Fatalf("object local path %q outside data dir", o.Local)
		}
	}
	for _, want := range []string{"uploads/" + img, "files/" + file, "audio/" + audio} {
		if !keys[want] {
			t.Fatalf("objects %v missing %q", keys, want)
		}
	}
	count := func(q string) int {
		var n int
		if err := sqldb.QueryRow(q).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if n := count("SELECT count(*) FROM sofreh WHERE id IN ('p0','p1')"); n != 0 {
		t.Fatalf("pages left: %d", n)
	}
	if n := count("SELECT count(*) FROM item WHERE sofreh_id IN ('p0','p1')"); n != 0 {
		t.Fatalf("items left: %d", n)
	}
	if n := count("SELECT count(*) FROM session"); n != 0 {
		t.Fatalf("sessions left: %d", n)
	}
	if n := count("SELECT count(*) FROM sofreh WHERE id='kid' AND referrer_id IS NULL"); n != 1 {
		t.Fatal("child sofreh should survive unlinked")
	}
	if n := count("SELECT count(*) FROM item WHERE id='i2'"); n != 1 {
		t.Fatal("child item should survive")
	}
	if n := count("SELECT count(*) FROM contact WHERE id='c0' AND sofreh_id IS NULL"); n != 1 {
		t.Fatal("support message should survive unlinked")
	}
	if _, ok := deleteSofrehGroup("p0"); ok {
		t.Fatal("deleting again should report not ok")
	}
}

// Soft delete hides the sofreh, restore brings it back inside the
// grace day, and purge after grace erases it for good.
func TestSoftDeleteRestorePurge(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := sqldb.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('s0','s','h','n','toranj',1,'s0',0)")
	exec("INSERT INTO session (token_hash, sofreh_id, expires_at) VALUES ('t0','s0',9999999999999)")
	now := nowMs()
	if !softDeleteSofrehGroup("s0", now) {
		t.Fatal("soft delete failed")
	}
	if getSofreh("s0") != nil {
		t.Fatal("deleted sofreh still visible")
	}
	if deletedAtOf("s0") != now {
		t.Fatal("deletedAtOf mismatch")
	}
	var sessions int
	_ = sqldb.QueryRow("SELECT count(*) FROM session").Scan(&sessions)
	if sessions != 0 {
		t.Fatal("sessions should end on delete")
	}
	if purgeExpiredDeleted(now+deleteGraceMs-1) != 0 {
		t.Fatal("purged inside grace")
	}
	if !restoreSofrehGroup("s0") || getSofreh("s0") == nil {
		t.Fatal("restore failed")
	}
	if !softDeleteSofrehGroup("s0", now) {
		t.Fatal("second soft delete failed")
	}
	if purgeExpiredDeleted(now+deleteGraceMs+1) != 1 {
		t.Fatal("purge after grace should erase 1")
	}
	var n int
	_ = sqldb.QueryRow("SELECT count(*) FROM sofreh WHERE id='s0'").Scan(&n)
	if n != 0 {
		t.Fatal("purged sofreh row remains")
	}
}
