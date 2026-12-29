package app

import (
	"bytes"
	"encoding/json"
	"image"
	"image/gif"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func submitCreation(t *testing.T, username, design string, photo []byte, status int) string {
	t.Helper()
	rec := httptest.NewRecorder()
	handleCreateSofreh(rec, creationRequest(t, username, design, photo))
	if rec.Code != status {
		t.Fatalf("create %s: got %d, want %d: %s", design, rec.Code, status, rec.Body)
	}
	var result struct{ ID, Error string }
	if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if status == 200 && result.ID == "" || status != 200 && (result.ID != "" || result.Error == "") {
		t.Fatalf("unexpected creation response: %s", rec.Body)
	}
	return result.ID
}

func TestCreationCapAndContinuation(t *testing.T) {
	setupCreationTest(t)
	setSetting("max_sofrehs", "1")
	// Both requests can pass the cached pre-check. Only one transaction can win.
	results := make(chan *httptest.ResponseRecorder, 2)
	for _, name := range []string{"guest_a", "guest_b"} {
		req := creationRequest(t, name, "kashan", nil)
		go func() {
			rec := httptest.NewRecorder()
			handleCreateSofreh(rec, req)
			results <- rec
		}()
	}
	a, b := <-results, <-results
	if b.Code == 200 {
		a, b = b, a
	}
	if a.Code != 200 || b.Code != 409 || logicalSofrehCount() != 1 {
		t.Fatalf("last slot: %d %s, %d %s", a.Code, a.Body, b.Code, b.Body)
	}
	var winner struct{ ID string }
	if err := json.Unmarshal(a.Body.Bytes(), &winner); err != nil {
		t.Fatal(err)
	}
	root := getSofreh(winner.ID)
	if root == nil {
		t.Fatal("missing winning board")
	}
	next, err := createContinuation(*root)
	if err != nil {
		t.Fatal(err)
	}
	if groupIDOf(next) != root.ID || logicalSofrehCount() != 1 {
		t.Fatal("continuation must not use a creation slot")
	}
	setSetting("max_sofrehs", "2")
	submitCreation(t, "guest_c", "kashan", nil, 200)
	setSetting("max_sofrehs", "0")
	submitCreation(t, "guest_d", "kashan", nil, 200)
}

func checkPreview(t *testing.T, id, etag string, want int) string {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/s/"+id+"/opengraph-image", nil)
	req.SetPathValue("id", id)
	req.Header.Set("If-None-Match", etag)
	rec := httptest.NewRecorder()
	handleOGImage(rec, req)
	tag := rec.Header().Get("ETag")
	if rec.Code != want || tag == "" {
		t.Fatalf("OG status %d, want %d; ETag %q", rec.Code, want, tag)
	}
	if want == 304 {
		if rec.Body.Len() != 0 || tag != etag {
			t.Fatal("invalid unchanged card response")
		}
	} else {
		cfg, err := png.DecodeConfig(rec.Body)
		if err != nil || cfg.Width != 1200 || cfg.Height != 630 || rec.Header().Get("Content-Type") != "image/png" {
			t.Fatalf("OG card %dx%d: %v", cfg.Width, cfg.Height, err)
		}
	}
	return tag
}

func TestCreationDesignsAndOpenGraph(t *testing.T) {
	setupCreationTest(t)
	submitCreation(t, "board_none", "not-a-carpet", nil, 400)
	for _, design := range []string{"lori", "balochi", "golvani"} {
		t.Run(design, func(t *testing.T) {
			id := submitCreation(t, "board_"+design, design, nil, 200)
			s := getSofreh(id)
			if s == nil || s.Design != design || ogBoard(s) == nil {
				t.Fatal("selected carpet unavailable for sharing")
			}
			tag := checkPreview(t, id, "", 200)
			if _, err := sqldb.Exec("INSERT INTO item (id,sofreh_id,kind,x,y,guest,message,reported,created_at) VALUES (?,?,'pumpkin',0.5,0.5,'guest','private',1,1)", id, id); err != nil {
				t.Fatal(err)
			}
			checkPreview(t, id, tag, 304)
			if _, err := sqldb.Exec("UPDATE item SET reported=0 WHERE id=?", id); err != nil {
				t.Fatal(err)
			}
			if checkPreview(t, id, tag, 200) == tag {
				t.Fatal("visible item did not refresh the preview")
			}
		})
	}
}

func TestCreationValidatesPhotoBeforePersisting(t *testing.T) {
	setupCreationTest(t)
	var buf bytes.Buffer
	src := image.NewRGBA(image.Rect(0, 0, 8, 8))
	if err := gif.Encode(&buf, src, nil); err != nil {
		t.Fatal(err)
	}
	submitCreation(t, "board_image", "upload", buf.Bytes(), 400)
	buf.Reset()
	if err := jpeg.Encode(&buf, src, nil); err != nil {
		t.Fatal(err)
	}
	// Replace the JPEG frame dimensions only, without allocating a large bitmap.
	oversized := bytes.Clone(buf.Bytes())
	frame := bytes.Index(oversized, []byte{0xff, 0xc0})
	if frame < 0 {
		t.Fatal("missing JPEG frame")
	}
	copy(oversized[frame+5:], []byte{0x10, 0, 0x10, 0})
	if _, err := processUpload(oversized); err != errTooManyPixels {
		t.Fatalf("oversized header: %v", err)
	}
	submitCreation(t, "board_image", "upload", oversized, 400)
	if logicalSofrehCount() != 0 {
		t.Fatal("invalid photo reserved a board")
	}
	id := submitCreation(t, "board_image", "upload", buf.Bytes(), 200)
	s := getSofreh(id)
	if s == nil || s.Image == nil {
		t.Fatal("missing uploaded photo")
	}
	photo, err := os.ReadFile(filepath.Join(uploadDir(), *s.Image))
	if err != nil {
		t.Fatal(err)
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(photo))
	if err != nil || format != "webp" || cfg.Width != 900 || cfg.Height != 1200 {
		t.Fatalf("stored image %s %dx%d: %v", format, cfg.Width, cfg.Height, err)
	}
}
