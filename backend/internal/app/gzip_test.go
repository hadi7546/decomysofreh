package app

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGzipMiddleware(t *testing.T) {
	big := strings.Repeat(`{"name":"سفره","gifts":3},`, 500)
	handler := gzipMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(200)
		_, _ = io.WriteString(w, big)
	}))

	req := httptest.NewRequest("GET", "/api/admin/referral-graph", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("expected gzip, got %q", rec.Header().Get("Content-Encoding"))
	}
	if rec.Body.Len() >= len(big)/2 {
		t.Fatalf("compressed %d bytes, raw %d", rec.Body.Len(), len(big))
	}
	zr, err := gzip.NewReader(rec.Body)
	if err != nil {
		t.Fatal(err)
	}
	out, _ := io.ReadAll(zr)
	if string(out) != big {
		t.Fatal("roundtrip mismatch")
	}

	// No Accept-Encoding: plain passthrough.
	req2 := httptest.NewRequest("GET", "/api/status", nil)
	rec2 := httptest.NewRecorder()
	handler.ServeHTTP(rec2, req2)
	if rec2.Header().Get("Content-Encoding") != "" || rec2.Body.String() != big {
		t.Fatal("plain passthrough broken")
	}

	// Small JSON stays plain even with gzip accepted.
	small := gzipMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(200)
		_, _ = io.WriteString(w, `{"full":true}`)
	}))
	req3 := httptest.NewRequest("GET", "/api/status", nil)
	req3.Header.Set("Accept-Encoding", "gzip")
	rec3 := httptest.NewRecorder()
	small.ServeHTTP(rec3, req3)
	if rec3.Header().Get("Content-Encoding") != "" || rec3.Body.String() != `{"full":true}` {
		t.Fatal("small body should stay plain")
	}

	// Images never compress.
	img := gzipMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/webp")
		w.WriteHeader(200)
		_, _ = w.Write(make([]byte, 4096))
	}))
	req4 := httptest.NewRequest("GET", "/api/sofreh/x/image", nil)
	req4.Header.Set("Accept-Encoding", "gzip")
	rec4 := httptest.NewRecorder()
	img.ServeHTTP(rec4, req4)
	if rec4.Header().Get("Content-Encoding") != "" || rec4.Body.Len() != 4096 {
		t.Fatal("image should pass through")
	}
}
