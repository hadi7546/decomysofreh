package app

import (
	"net/http/httptest"
	"strings"
	"testing"
)

// A guest edits only their own letter, and only before unlock.
func TestGuestEditLetter(t *testing.T) {
	oldDir, oldDB, oldRead, oldUnlock := dataDir, sqldb, sqldbRead, unlockAtMs
	defer func() { dataDir, sqldb, sqldbRead, unlockAtMs = oldDir, oldDB, oldRead, oldUnlock }()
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
	exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('p0','s','h','صاحب','toranj',1,'p0',0)")
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, enc, created_at, guest_hash) VALUES ('i0','p0','tea',0.5,0.5,'قدیمی','','{\"old\":1}',1,'mine')")
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash) VALUES ('i1','p0','tea',0.4,0.4,'دیگری','متن',2,'theirs')")

	enc := `{"epk":"e","iv":"i","ct":"c"}`
	// Foreign guest cannot edit.
	if _, found, owned := editOwnLetter("i0", "theirs", "x", "", &enc); !found || owned {
		t.Fatalf("foreign edit: found=%v owned=%v", found, owned)
	}
	// Unknown item.
	if _, found, _ := editOwnLetter("nope", "mine", "x", "", &enc); found {
		t.Fatal("unknown item reported found")
	}
	// Own edit replaces name + sealed letter, plaintext stays empty.
	pageID, found, owned := editOwnLetter("i0", "mine", "جدید", "", &enc)
	if !found || !owned || pageID != "p0" {
		t.Fatalf("own edit: page=%q found=%v owned=%v", pageID, found, owned)
	}
	var guest, message, gotEnc string
	if err := sqldb.QueryRow("SELECT guest, message, enc FROM item WHERE id = 'i0'").Scan(&guest, &message, &gotEnc); err != nil {
		t.Fatal(err)
	}
	if guest != "جدید" || message != "" || gotEnc != enc {
		t.Fatalf("after edit guest=%q message=%q enc=%q", guest, message, gotEnc)
	}
	// Other item untouched.
	if err := sqldb.QueryRow("SELECT guest FROM item WHERE id = 'i1'").Scan(&guest); err != nil || guest != "دیگری" {
		t.Fatalf("other item touched: %q %v", guest, err)
	}

	// Handler: after unlock, edits are frozen (410) before anything else.
	unlockAtMs = nowMs() - 1000
	req := httptest.NewRequest("PATCH", "/api/item/i0/letter", strings.NewReader(`{"guest":"x","message":"y"}`))
	req.SetPathValue("id", "i0")
	rec := httptest.NewRecorder()
	handleEditLetter(rec, req)
	if rec.Code != 410 {
		t.Fatalf("edit after unlock = %d, want 410", rec.Code)
	}
	// Before unlock, a stranger cookie gets 403 and nothing changes.
	unlockAtMs = nowMs() + 3600_000
	req = httptest.NewRequest("PATCH", "/api/item/i0/letter", strings.NewReader(`{"guest":"غریبه","message":"متن تازه"}`))
	req.SetPathValue("id", "i0")
	rec = httptest.NewRecorder()
	handleEditLetter(rec, req)
	if rec.Code != 403 {
		t.Fatalf("stranger edit = %d %s, want 403", rec.Code, rec.Body.String())
	}
	if err := sqldb.QueryRow("SELECT guest FROM item WHERE id = 'i0'").Scan(&guest); err != nil || guest != "جدید" {
		t.Fatalf("stranger edit changed guest: %q %v", guest, err)
	}
}
