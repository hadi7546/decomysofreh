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

func TestEditLetterInvalidPictureDoesNotLeaveNewAudio(t *testing.T) {
	setupTicketTest(t)
	oldUnlock := unlockAtMs
	t.Cleanup(func() { unlockAtMs = oldUnlock })
	unlockAtMs = nowMs() + 60_000
	guest := strings.Repeat("a", 32)
	if _, err := sqldb.Exec(`
		INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, pub_key)
		VALUES ('media-board','s','h','a','toranj',1,'media-board',0,'public');
		INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash)
		VALUES ('media-item','media-board','tea',0.5,0.5,'guest','',1,?);
	`, hashToken(guest)); err != nil {
		t.Fatal(err)
	}
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	for name, value := range map[string]string{
		"guest": "guest", "audioAction": "replace", "fileAction": "replace",
		"audioEnc": `{"epk":"` + strings.Repeat("A", 87) + `","iv":"` + strings.Repeat("B", 16) + `","mime":"audio/webm"}`,
	} {
		if err := form.WriteField(name, value); err != nil {
			t.Fatal(err)
		}
	}
	audio, err := form.CreateFormFile("audio", "sealed")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := audio.Write([]byte("sealed audio")); err != nil {
		t.Fatal(err)
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPatch, "/api/item/media-item/letter", &body)
	req.SetPathValue("id", "media-item")
	req.Header.Set("Content-Type", form.FormDataContentType())
	req.AddCookie(&http.Cookie{Name: guestCookie, Value: guest})
	rec := httptest.NewRecorder()
	handleEditLetter(rec, req)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "عکس رمزنگاری نشده") {
		t.Fatalf("unexpected edit response %d %q", rec.Code, rec.Body.String())
	}
	if files, err := os.ReadDir(audioDir()); err != nil || len(files) != 0 {
		t.Fatalf("invalid edit left audio behind: %v, %v", files, err)
	}
}
