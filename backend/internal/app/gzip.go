package app

// gzip for text/JSON responses. nginx in front has gzip off and the
// Go handlers never compressed, so the heaviest admin payload (the
// referral graph, ~2.3MB of JSON at 16k sofrehs) crossed the wire
// raw on every open. BestSpeed: CPU is the scarce resource here
// (the container is capped well under the host), and level 1 still
// shrinks JSON several-fold. Small bodies and already-encoded
// payloads (images, audio, files) pass through untouched.

import (
	"compress/gzip"
	"net/http"
	"strings"
	"sync"
)

var gzipPool = sync.Pool{
	New: func() any {
		gz, _ := gzip.NewWriterLevel(nil, gzip.BestSpeed)
		return gz
	},
}

const gzipMinBytes = 1024

type gzipWriter struct {
	http.ResponseWriter
	status  int
	buf     []byte
	gz      *gzip.Writer
	decided bool // buffering finished: either gzipping or plain
	plain   bool
}

func compressible(ct string) bool {
	// image/svg+xml is deliberately excluded: gzipping strips
	// Content-Length and the CDN then refuses to cache item art.
	return strings.HasPrefix(ct, "application/json") ||
		strings.HasPrefix(ct, "text/") ||
		strings.HasPrefix(ct, "application/javascript")
}

func (g *gzipWriter) WriteHeader(status int) {
	if g.status == 0 {
		g.status = status
	}
}

func (g *gzipWriter) decide() {
	g.decided = true
	h := g.ResponseWriter.Header()
	if (g.status != 0 && g.status != http.StatusOK) || h.Get("Content-Encoding") != "" ||
		h.Get("Content-Range") != "" || !compressible(h.Get("Content-Type")) {
		g.plain = true
		return
	}
	h.Del("Content-Length")
	h.Set("Content-Encoding", "gzip")
	h.Add("Vary", "Accept-Encoding")
	g.gz = gzipPool.Get().(*gzip.Writer)
	g.gz.Reset(g.ResponseWriter)
}

func (g *gzipWriter) Write(p []byte) (int, error) {
	if g.plain {
		g.flushHeaderOnce()
		return g.ResponseWriter.Write(p)
	}
	if g.gz != nil {
		return g.gz.Write(p)
	}
	// Still buffering: decide once enough bytes are in hand.
	g.buf = append(g.buf, p...)
	if len(g.buf) < gzipMinBytes {
		return len(p), nil
	}
	g.decide()
	g.flushHeaderOnce()
	if g.plain {
		_, err := g.ResponseWriter.Write(g.buf)
		g.buf = nil
		return len(p), err
	}
	_, err := g.gz.Write(g.buf)
	g.buf = nil
	return len(p), err
}

func (g *gzipWriter) flushHeaderOnce() {
	if g.status >= 0 {
		status := g.status
		g.status = -1
		if status == 0 {
			status = http.StatusOK
		}
		g.ResponseWriter.WriteHeader(status)
	}
}

// finish flushes whatever is still buffered at handler return.
func (g *gzipWriter) finish() {
	if g.gz != nil {
		_ = g.gz.Close()
		gzipPool.Put(g.gz)
		g.gz = nil
		return
	}
	if len(g.buf) > 0 {
		// Under the threshold: send plain, exactly as written.
		g.flushHeaderOnce()
		_, _ = g.ResponseWriter.Write(g.buf)
		g.buf = nil
		return
	}
	g.flushHeaderOnce()
}

func (g *gzipWriter) Flush() {
	if g.gz != nil {
		_ = g.gz.Flush()
	}
	if f, ok := g.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func gzipMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			next.ServeHTTP(w, r)
			return
		}
		gw := &gzipWriter{ResponseWriter: w}
		next.ServeHTTP(gw, r)
		gw.finish()
	})
}
