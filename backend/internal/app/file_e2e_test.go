package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Sealed attachments + legacy plaintext: unlock gate, group session
// across continuation pages, and no name/size in the owner view before
// unlock. Also covers the ticket-thread duplicate cleanup at startup.
func TestFileUnlockGateGroupSessionAndTicketDedupe(t *testing.T) {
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
	pub := `{"kty":"EC","crv":"P-256","x":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","y":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}`
	exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, pub_key, username) VALUES ('p0','s','h','n','toranj',1,'p0',0,?,'owner1')", pub)
	exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, pub_key) VALUES ('p1','s','h','n','toranj',2,'p0',1,?)", pub)
	encStored := strings.Repeat("a", 32)
	legacyStored := strings.Repeat("b", 32)
	audioStored := strings.Repeat("c", 32)
	if err := os.MkdirAll(fileDir(), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(audioDir(), 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(fileDir(), encStored), []byte("ciphertext-not-jpeg"), 0o644)
	_ = os.WriteFile(filepath.Join(fileDir(), legacyStored), []byte("\xff\xd8\xfflegacy"), 0o644)
	_ = os.WriteFile(filepath.Join(audioDir(), audioStored), []byte("sealed-audio"), 0o644)
	fileEnc := `{"epk":"` + strings.Repeat("A", 87) + `","iv":"` + strings.Repeat("B", 16) + `","meta":{"epk":"` + strings.Repeat("A", 87) + `","iv":"` + strings.Repeat("B", 16) + `","ct":"` + strings.Repeat("C", 40) + `"}}`
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash, file_stored, file_size, file_enc) VALUES ('ienc','p0','tea',0.5,0.5,'g','',1,'g1',?,19,?)", encStored, fileEnc)
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash, file_name, file_stored, file_size) VALUES ('ileg','p0','tea',0.5,0.5,'g','',2,'g2','old.jpg',?,9)", legacyStored)
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash, audio_stored, audio_enc) VALUES ('iaud','p0','tea',0.5,0.5,'g','',3,'g3',?,'{}')", audioStored)
	exec(`INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash, reported) VALUES
	('later','p1','tea',0,0,'g','second',4,'g4',0),
	('early','p1','tea',0,0,'g','first',1,'g5',1)`)
	var pending pendingItemMedia
	stored, enc, err := pending.store(videoDir(), "", []byte("sealed-video"), VideoEnc{Epk: strings.Repeat("A", 87), Iv: strings.Repeat("B", 16), Mime: "video/mp4"})
	if err != nil {
		t.Fatal(err)
	}
	exec("UPDATE item SET video_stored=?,video_enc=? WHERE id='iaud'", stored, enc)
	// Session minted on the continuation page p1 only.
	token := "testtoken123"
	exec("INSERT INTO session (token_hash, sofreh_id, expires_at) VALUES (?, 'p1', ?)", hashToken(token), nowMs()+3600_000)

	get := func(handler func(http.ResponseWriter, *http.Request), path, id string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", path, nil)
		req.SetPathValue("id", id)
		req.AddCookie(&http.Cookie{Name: ownerCookie, Value: token})
		rec := httptest.NewRecorder()
		handler(rec, req)
		return rec
	}

	// Before unlock: file (sealed + legacy) and audio are 404 even with
	// a group session; owner view hides name/size/fileEnc.
	unlockAtMs = nowMs() + 3600_000
	if rec := get(handleItemFile, "/api/item/ienc/file", "ienc"); rec.Code != 404 {
		t.Fatalf("sealed file before unlock = %d, want 404", rec.Code)
	}
	if rec := get(handleItemFile, "/api/item/ileg/file", "ileg"); rec.Code != 404 {
		t.Fatalf("legacy file before unlock = %d, want 404", rec.Code)
	}
	if rec := get(handleItemAudio, "/api/item/iaud/audio", "iaud"); rec.Code != 404 {
		t.Fatalf("audio before unlock = %d, want 404", rec.Code)
	}
	if rec := get(handleItemVideo, "/api/item/iaud/video", "iaud"); rec.Code != 404 {
		t.Fatalf("video before unlock = %d", rec.Code)
	}
	// Owner view needs a session for the exact page; mint one for p0 too
	// via direct insert (login would rotate p1's).
	exec("INSERT INTO session (token_hash, sofreh_id, expires_at) VALUES (?, 'p0', ?)", hashToken(token+"p0"), nowMs()+3600_000)
	ownerView := func(unlocked bool) string {
		req := httptest.NewRequest("GET", "/api/sofreh/p0/owner", nil)
		req.SetPathValue("id", "p0")
		req.AddCookie(&http.Cookie{Name: ownerCookie, Value: token + "p0"})
		rec := httptest.NewRecorder()
		handleOwnerView(rec, req)
		if rec.Code != 200 {
			t.Fatalf("owner view = %d", rec.Code)
		}
		var view struct {
			Pages []struct {
				Sofreh struct{ ID string }
				Items  []struct {
					ID       string
					Reported int
					Message  *string
				}
			}
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &view); err != nil {
			t.Fatal(err)
		}
		if len(view.Pages) != 2 || view.Pages[0].Sofreh.ID != "p0" || len(view.Pages[0].Items) != 3 || view.Pages[1].Sofreh.ID != "p1" {
			t.Fatal(rec.Body.String())
		}
		items := view.Pages[1].Items
		if len(items) != 2 || items[0].ID != "early" || items[0].Reported != 1 || items[1].ID != "later" {
			t.Fatal(rec.Body.String())
		}
		if msg := items[0].Message; (msg != nil) != unlocked || (msg != nil && *msg != "first") {
			t.Fatal(rec.Body.String())
		}
		return rec.Body.String()
	}
	if body := ownerView(false); strings.Contains(body, "videoEnc") || strings.Contains(body, "old.jpg") || strings.Contains(body, "fileEnc") {
		t.Fatalf("owner view before unlock leaks attachment metadata: %s", body)
	}

	// After unlock: continuation-page session downloads page-0 media.
	unlockAtMs = nowMs() - 1000
	if rec := get(handleItemFile, "/api/item/ienc/file", "ienc"); rec.Code != 200 || rec.Body.String() != "ciphertext-not-jpeg" {
		t.Fatalf("sealed file after unlock = %d %q", rec.Code, rec.Body.String())
	}
	if rec := get(handleItemFile, "/api/item/ileg/file", "ileg"); rec.Code != 200 || !strings.Contains(rec.Body.String(), "legacy") {
		t.Fatalf("legacy file after unlock = %d %q", rec.Code, rec.Body.String())
	}
	if rec := get(handleItemAudio, "/api/item/iaud/audio", "iaud"); rec.Code != 200 {
		t.Fatalf("audio via group session = %d, want 200", rec.Code)
	}
	if body := ownerView(true); !strings.Contains(body, "video/mp4") || !strings.Contains(body, "old.jpg") || !strings.Contains(body, "fileEnc") {
		t.Fatalf("owner view after unlock missing attachment metadata: %s", body)
	}
	if rec := get(handleItemVideo, "/api/item/iaud/video", "iaud"); rec.Code != 200 || rec.Body.String() != "sealed-video" {
		t.Fatalf("video after unlock = %d %q", rec.Code, rec.Body.String())
	}
	exec("UPDATE item SET reported=1 WHERE id='iaud'")
	if rec := get(handleItemVideo, "/api/item/iaud/video", "iaud"); rec.Code != 404 {
		t.Fatalf("reported video = %d", rec.Code)
	}
	// No session at all: 401.
	req := httptest.NewRequest("GET", "/api/item/ienc/file", nil)
	req.SetPathValue("id", "ienc")
	rec := httptest.NewRecorder()
	handleItemFile(rec, req)
	if rec.Code != 401 {
		t.Fatalf("file without session = %d, want 401", rec.Code)
	}

	// isFileEnc shape.
	good := map[string]any{"epk": strings.Repeat("A", 87), "iv": strings.Repeat("B", 16),
		"meta": map[string]any{"epk": strings.Repeat("A", 87), "iv": strings.Repeat("B", 16), "ct": strings.Repeat("C", 40)}}
	if _, ok := isFileEnc(good); !ok {
		t.Fatal("valid fileEnc rejected")
	}
	if _, ok := isFileEnc(map[string]any{"epk": "x"}); ok {
		t.Fatal("invalid fileEnc accepted")
	}

	// Ticket duplicates from the old every-startup backfill are removed
	// on reopen; sole backfill rows (pre-thread tickets) survive, and
	// new tickets gain no duplicate.
	exec("INSERT INTO contact (id, contact, message, created_at, reply, reply_at) VALUES ('tnew','c','hello',1000,'hi',2000)")
	exec("INSERT INTO contact_message (id, contact_id, sender, message, created_at) VALUES ('r1','tnew','user','hello',1000)")
	exec("INSERT INTO contact_message (id, contact_id, sender, message, created_at) VALUES ('tnew:u','tnew','user','hello',1000)")
	exec("INSERT INTO contact_message (id, contact_id, sender, message, created_at) VALUES ('r2','tnew','admin','hi',2000)")
	exec("INSERT INTO contact_message (id, contact_id, sender, message, created_at) VALUES ('tnew:a','tnew','admin','hi',2000)")
	exec("INSERT INTO contact (id, contact, message, created_at, reply, reply_at) VALUES ('told','c','old msg',500,'old reply',600)")
	sqldb.Close()
	sqldbRead.Close()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	count := func(contactID string) int {
		var n int
		if err := sqldb.QueryRow("SELECT count(*) FROM contact_message WHERE contact_id = ?", contactID).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if n := count("tnew"); n != 2 {
		t.Fatalf("tnew thread = %d messages, want 2 (dupes removed)", n)
	}
	if n := count("told"); n != 2 {
		t.Fatalf("told thread = %d messages, want 2 (backfilled once)", n)
	}
	// Reopen again: still no duplicates.
	sqldb.Close()
	sqldbRead.Close()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	if n := count("tnew"); n != 2 {
		t.Fatalf("tnew after second reopen = %d, want 2", n)
	}
	if n := count("told"); n != 2 {
		t.Fatalf("told after second reopen = %d, want 2", n)
	}
}
