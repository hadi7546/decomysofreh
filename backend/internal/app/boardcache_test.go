package app

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestBoardPagesFromContinuation(t *testing.T) {
	setupTicketTest(t)
	_, err := sqldb.Exec(`
	INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, hide_names) VALUES
	('p0','s','h','a','toranj',1,NULL,0,0),
	('p1','s','h','a','toranj',2,'p0',1,1),
	('p2','s','h','a','toranj',3,'p0',2,0);
	INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash, reported, admin_item) VALUES
	('a','p0','an',0.5,0.5,'visible','',1,'a',0,0),
	('b','p1','an',0.5,0.5,'hidden','',2,'b',0,1),
	('c','p2','an',0.5,0.5,'reported','',3,'c',1,0)`)
	if err != nil {
		t.Fatal(err)
	}
	pages, err := loadBoardPages(t.Context(), "p1")
	if err != nil {
		t.Fatal(err)
	}
	if len(pages) != 3 || len(pages[0].Items) != 1 || pages[0].Items[0].Guest != "visible" ||
		len(pages[1].Items) != 1 || pages[1].Items[0].Guest != "" || !pages[1].Items[0].Admin ||
		pages[2].Items == nil || len(pages[2].Items) != 0 {
		t.Fatalf("unexpected pages: %+v", pages)
	}
}

func TestBoardCacheRejectsInFlightSnapshotAfterBust(t *testing.T) {
	const root, continuation = "cache-race-root", "cache-race-new-page"
	key := boardCacheKey(root, false)
	t.Cleanup(func() { boardCacheBust(root) })
	read, resume, finished := make(chan struct{}), make(chan struct{}), make(chan struct{})
	go func() {
		defer close(finished)
		generation := boardCacheGeneration()
		// The snapshot predates a new continuation page.
		close(read)
		<-resume
		boardCacheSet(key, generation, []byte("stale"), "stale", []string{root})
	}()
	<-read
	boardCacheBust(root)
	generation := boardCacheGeneration()
	boardCacheSet(key, generation, []byte("fresh"), "fresh", []string{root, continuation})
	close(resume)
	<-finished
	if body, etag, hit := boardCacheGet(key, generation); !hit || string(body) != "fresh" || etag != "fresh" {
		t.Fatalf("stale fill overwrote fresh entry: body=%q etag=%q hit=%v", body, etag, hit)
	}
	boardCacheBust(continuation)
	if _, _, hit := boardCacheGet(key, boardCacheGeneration()); hit {
		t.Fatal("continuation invalidation left a cached root board")
	}
}

func TestOwnerDesignInvalidatesContinuationBoard(t *testing.T) {
	setupTicketTest(t)
	const root, child = "board-design-root", "board-design-child"
	if _, err := sqldb.Exec(`
		INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page)
		VALUES (?, 's','h','a','toranj',1,?,0), (?, 's','h','a','toranj',2,?,1)`,
		root, root, child, root); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { boardCacheBust(root) })
	read := func() *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", "/api/sofreh/"+child+"/items", nil)
		req.SetPathValue("id", child)
		rec := httptest.NewRecorder()
		handleBoardItems(rec, req)
		return rec
	}
	before := read()
	if before.Code != 200 || strings.Count(before.Body.String(), `"design":"toranj"`) != 2 {
		t.Fatalf("initial board = %d %s", before.Code, before.Body.String())
	}
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	if err := form.WriteField("design", "kashan"); err != nil {
		t.Fatal(err)
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("POST", "/api/sofreh/"+root+"/owner/design", &body)
	req.SetPathValue("id", root)
	req.Header.Set("Content-Type", form.FormDataContentType())
	req.AddCookie(&http.Cookie{Name: ownerCookie, Value: newSession(root)})
	rec := httptest.NewRecorder()
	handleOwnerDesign(rec, req)
	if rec.Code != 200 {
		t.Fatalf("design update = %d %s", rec.Code, rec.Body.String())
	}
	after := read()
	if after.Code != 200 || strings.Count(after.Body.String(), `"design":"kashan"`) != 2 ||
		after.Header().Get("ETag") == before.Header().Get("ETag") {
		t.Fatalf("updated board = %d %s", after.Code, after.Body.String())
	}
}
