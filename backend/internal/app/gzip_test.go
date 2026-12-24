package app

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGzipSplitWrite(t *testing.T) {
	for _, flush := range []bool{false, true} {
		rec := httptest.NewRecorder()
		rec.Header().Set("Content-Type", "text/plain")
		w := &gzipWriter{ResponseWriter: rec}
		prefix := strings.Repeat("a", gzipMinBytes-1)
		_, _ = w.Write([]byte(prefix))
		if flush {
			w.Flush()
			if rec.Body.String() != prefix {
				t.Fatal("flush did not send buffered prefix")
			}
		}
		_, _ = w.Write([]byte("b"))
		w.finish()
		var body io.Reader = rec.Body
		if !flush {
			zr, err := gzip.NewReader(body)
			if err != nil {
				t.Fatal(err)
			}
			defer zr.Close()
			body = zr
		}
		got, err := io.ReadAll(body)
		if err != nil || string(got) != prefix+"b" {
			t.Fatalf("split response mismatch with flush=%v: %v", flush, err)
		}
	}
}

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

// Image responses must carry Content-Length or the CDN will not cache
// them (chunked origin responses get wcdn-status: NFC).
func TestImageContentLength(t *testing.T) {
	for _, tc := range []struct {
		path    string
		name    string
		value   string
		handler http.HandlerFunc
	}{
		{"/api/design/toranj?w=540", "key", "toranj", handleDesign},
		{"/api/item-art/candle", "kind", "candle", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "image/svg+xml")
			writeImage(w, []byte(strings.Repeat("<svg/>", 500)))
		}},
	} {
		req := httptest.NewRequest("GET", tc.path, nil)
		req.Header.Set("Accept-Encoding", "gzip")
		// PathValue is set by the mux in production; emulate it.
		req.SetPathValue(tc.name, tc.value)
		rec := httptest.NewRecorder()
		gzipMiddleware(tc.handler).ServeHTTP(rec, req)
		if rec.Code != 200 {
			t.Fatalf("%s: status %d", tc.path, rec.Code)
		}
		cl := rec.Header().Get("Content-Length")
		if cl == "" || cl != itoa(rec.Body.Len()) {
			t.Fatalf("%s: Content-Length %q, body %d bytes", tc.path, cl, rec.Body.Len())
		}
		if rec.Header().Get("Content-Encoding") != "" {
			t.Fatalf("%s: image must not be gzipped", tc.path)
		}
	}
}
