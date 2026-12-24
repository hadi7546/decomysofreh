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
	"io"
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
	status int
	buf    []byte
	gz     *gzip.Writer
	dst    io.Writer // nil until the compression decision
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
	g.dst = g.ResponseWriter
	h := g.ResponseWriter.Header()
	if (g.status != 0 && g.status != http.StatusOK) || h.Get("Content-Encoding") != "" ||
		h.Get("Content-Range") != "" || !compressible(h.Get("Content-Type")) {
		return
	}
	h.Del("Content-Length")
	h.Set("Content-Encoding", "gzip")
	h.Add("Vary", "Accept-Encoding")
	g.gz = gzipPool.Get().(*gzip.Writer)
	g.gz.Reset(g.ResponseWriter)
	g.dst = g.gz
}

func (g *gzipWriter) Write(p []byte) (int, error) {
	if g.dst != nil {
		return g.dst.Write(p)
	}
	// Only copy writes that must survive until the next call.
	if len(p) < gzipMinBytes-len(g.buf) {
		g.buf = append(g.buf, p...)
		return len(p), nil
	}
	g.decide()
	if err := g.commit(); err != nil {
		return 0, err
	}
	return g.dst.Write(p)
}

func (g *gzipWriter) commit() error {
	if g.dst == nil {
		// An early Flush or handler return commits a small response as plain.
		g.dst = g.ResponseWriter
	}
	if g.status >= 0 {
		status := g.status
		g.status = -1
		if status == 0 {
			status = http.StatusOK
		}
		g.ResponseWriter.WriteHeader(status)
	}
	if len(g.buf) > 0 {
		_, err := g.dst.Write(g.buf)
		g.buf = nil
		return err
	}
	return nil
}

// finish flushes whatever is still buffered at handler return.
func (g *gzipWriter) finish() {
	_ = g.commit()
	if g.gz != nil {
		_ = g.gz.Close()
		g.gz.Reset(io.Discard)
		gzipPool.Put(g.gz)
		g.gz = nil
	}
}

func (g *gzipWriter) Flush() {
	_ = g.commit()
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
