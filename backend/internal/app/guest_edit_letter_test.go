package app

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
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

// Voice/picture delete+replace and letter append, own item only.
func TestGuestEditMediaAndAppend(t *testing.T) {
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
	oldAudio := "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	oldFile := "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, enc, created_at, guest_hash, audio_stored, audio_enc, file_stored, file_enc, file_name, file_size) VALUES ('i0','p0','tea',0.5,0.5,'مهمون','','{\"main\":1}',1,'mine',?,'{\"a\":1}',?,'{\"f\":1}','old.jpg',10)", oldAudio, oldFile)

	// Foreign guest cannot delete media or append.
	if _, _, _, _, _, found, owned := editOwnItem("i0", "theirs", editOwnItemInput{Guest: "x", LetterMode: "keep", AudioAction: "delete", FileAction: "delete"}); !found || owned {
		t.Fatalf("foreign media edit: found=%v owned=%v", found, owned)
	}
	// Append keeps the main sealed letter and stacks chunks.
	chunk1 := `{"epk":"e1","iv":"i1","ct":"c1"}`
	chunk2 := `{"epk":"e2","iv":"i2","ct":"c2"}`
	for _, c := range []string{chunk1, chunk2} {
		cc := c
		if _, _, _, hasA, hasF, found, owned := editOwnItem("i0", "mine", editOwnItemInput{Guest: "مهمون", LetterMode: "append", Enc: &cc, AudioAction: "keep", FileAction: "keep"}); !found || !owned || !hasA || !hasF {
			t.Fatalf("append: found=%v owned=%v hasA=%v hasF=%v", found, owned, hasA, hasF)
		}
	}
	var mainEnc, appendEnc string
	if err := sqldb.QueryRow("SELECT enc, enc_append FROM item WHERE id='i0'").Scan(&mainEnc, &appendEnc); err != nil {
		t.Fatal(err)
	}
	if mainEnc != `{"main":1}` || appendEnc != "["+chunk1+","+chunk2+"]" {
		t.Fatalf("append stored main=%q append=%q", mainEnc, appendEnc)
	}
	// Delete voice + picture: columns cleared, old objects reported.
	_, old, _, hasA, hasF, found, owned := editOwnItem("i0", "mine", editOwnItemInput{Guest: "مهمون", LetterMode: "keep", AudioAction: "delete", FileAction: "delete"})
	if !found || !owned || hasA || hasF || len(old) != 2 {
		t.Fatalf("delete media: found=%v owned=%v hasA=%v hasF=%v old=%v", found, owned, hasA, hasF, old)
	}
	var aStored, fStored, fName any
	if err := sqldb.QueryRow("SELECT audio_stored, file_stored, file_name FROM item WHERE id='i0'").Scan(&aStored, &fStored, &fName); err != nil {
		t.Fatal(err)
	}
	if aStored != nil || fStored != nil || fName != nil {
		t.Fatalf("media not cleared: %v %v %v", aStored, fStored, fName)
	}
	// Replace both with new sealed media.
	newAudio, newAudioEnc := "cccccccccccccccccccccccccccccccc", `{"a":2}`
	newFile, newFileEnc := "dddddddddddddddddddddddddddddddd", `{"f":2}`
	var newSize int64 = 123
	_, old, _, hasA, hasF, found, owned = editOwnItem("i0", "mine", editOwnItemInput{
		Guest: "مهمون", LetterMode: "keep",
		AudioAction: "replace", AudioStored: &newAudio, AudioEnc: &newAudioEnc,
		FileAction: "replace", FileStored: &newFile, FileSize: &newSize, FileEnc: &newFileEnc,
	})
	if !found || !owned || !hasA || !hasF || len(old) != 0 {
		t.Fatalf("replace media: found=%v owned=%v hasA=%v hasF=%v old=%v", found, owned, hasA, hasF, old)
	}
	var gotA, gotF string
	if err := sqldb.QueryRow("SELECT audio_stored, file_stored FROM item WHERE id='i0'").Scan(&gotA, &gotF); err != nil || gotA != newAudio || gotF != newFile {
		t.Fatalf("replaced stored: %q %q %v", gotA, gotF, err)
	}

	for _, step := range []struct {
		action, name, removed string
		has                   bool
	}{
		{"replace", oldAudio, "", true},
		{"keep", "", "", true},
		{"replace", newAudio, "video/" + oldAudio, true},
		{"delete", "", "video/" + newAudio, false},
	} {
		_, objects, hasVideo, audio, file, found, owned := editOwnItem("i0", "mine", editOwnItemInput{
			Guest: "مهمون", LetterMode: "keep", AudioAction: "keep", FileAction: "keep", VideoAction: step.action, VideoStored: &step.name, VideoEnc: &newAudioEnc,
		})
		if !owned || !found || !audio || !file || hasVideo != step.has || (step.removed == "" && len(objects) != 0) || (step.removed != "" && (len(objects) != 1 || objects[0].Key != step.removed)) {
			t.Fatalf("video %s: hasVideo=%v old=%v", step.action, hasVideo, objects)
		}
	}
}

func TestVideoEnc(t *testing.T) {
	epk, iv := strings.Repeat("A", 87), strings.Repeat("B", 16)
	for _, tc := range []struct {
		key, nonce, mime string
		want             bool
	}{
		{epk, iv, "video/mp4", true},
		{epk, iv, "video/webm;codecs=vp8,opus", true},
		{epk, iv, "audio/webm", false},
		{epk, iv, "video/", false},
		{epk, iv, "video/" + strings.Repeat("x", 95), false},
		{epk[1:], iv, "video/mp4", false},
		{epk, iv[1:] + "!", "video/mp4", false},
	} {
		if _, ok := isVideoEnc(map[string]any{"epk": tc.key, "iv": tc.nonce, "mime": tc.mime}); ok != tc.want {
			t.Errorf("unexpected validation for %+v", tc)
		}
	}
}

func TestGuestEditRejectedPictureCleansPendingAudio(t *testing.T) {
	setupTicketTest(t)
	oldUnlock := unlockAtMs
	t.Cleanup(func() { unlockAtMs = oldUnlock })
	unlockAtMs = nowMs() + 3600_000
	setSetting("audio_enabled", "1")
	setSetting("file_upload_enabled", "1")
	const guest = "0123456789abcdefghijklmnopqrstuv"
	_, err := sqldb.Exec(`
		INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, pub_key)
		VALUES ('media-board','s','h','a','toranj',1,'pk');
		INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash)
		VALUES ('media-item','media-board','tea',0.5,0.5,'a','',1,?)`, hashToken(guest))
	if err != nil {
		t.Fatal(err)
	}
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	fields := map[string]string{
		"guest":       "Guest",
		"audioAction": "replace",
		"audioEnc":    `{"epk":"` + strings.Repeat("A", 87) + `","iv":"` + strings.Repeat("B", 16) + `","mime":"audio/wav"}`,
		"fileAction":  "replace",
	}
	for name, value := range fields {
		if err := form.WriteField(name, value); err != nil {
			t.Fatal(err)
		}
	}
	audio, err := form.CreateFormFile("audio", "voice.wav")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := audio.Write([]byte("sealed audio")); err != nil {
		t.Fatal(err)
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("PATCH", "/api/item/media-item/letter", &body)
	req.SetPathValue("id", "media-item")
	req.Header.Set("Content-Type", form.FormDataContentType())
	req.AddCookie(&http.Cookie{Name: guestCookie, Value: guest})
	rec := httptest.NewRecorder()
	handleEditLetter(rec, req)
	if rec.Code != 400 || !strings.Contains(rec.Body.String(), "عکس رمزنگاری نشده") {
		t.Fatalf("edit = %d %s", rec.Code, rec.Body.String())
	}
	entries, err := os.ReadDir(audioDir())
	if err != nil || len(entries) != 0 {
		t.Fatalf("rejected edit left pending audio: %v, %v", entries, err)
	}
}
