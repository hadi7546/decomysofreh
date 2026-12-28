package app

import (
	"net/http/httptest"
	"testing"
)

// Exercise the actual board handler, including its SQLite visibility check.
func BenchmarkBoardHTTP(b *testing.B) {
	setupTicketTest(b)
	const id = "board-bench"
	_, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at) VALUES (?, 's','h','a','toranj',1)", id)
	if err != nil {
		b.Fatal(err)
	}
	boardCacheBust(id)
	b.Cleanup(func() { boardCacheBust(id) })
	req := httptest.NewRequest("GET", "/api/sofreh/"+id+"/items", nil)
	req.SetPathValue("id", id)
	warm := httptest.NewRecorder()
	handleBoardItems(warm, req)
	if warm.Code != 200 {
		b.Fatal(warm.Code)
	}
	req.Header.Set("If-None-Match", warm.Header().Get("ETag"))
	b.ReportAllocs()
	for b.Loop() {
		w := httptest.NewRecorder()
		handleBoardItems(w, req)
		if w.Code != 304 {
			b.Fatal(w.Code)
		}
	}
}

func TestCachedBoardVisibility(t *testing.T) {
	setupTicketTest(t)
	const id = "board-visibility"
	t.Cleanup(func() { delete(hidden, id); boardCacheBust(id) })
	exec := func(q string) {
		t.Helper()
		if _, err := sqldb.Exec(q, id); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at) VALUES (?, 's','h','a','toranj',1)")
	check := func(want int) {
		t.Helper()
		req := httptest.NewRequest("GET", "/api/sofreh/"+id+"/items", nil)
		req.SetPathValue("id", id)
		w := httptest.NewRecorder()
		handleBoardItems(w, req)
		if w.Code != want {
			t.Fatalf("got %d, want %d", w.Code, want)
		}
	}
	check(200)
	hidden[id] = true
	check(404)
	delete(hidden, id)
	exec("UPDATE sofreh SET deleted_at=1 WHERE id=?")
	check(404)
}
