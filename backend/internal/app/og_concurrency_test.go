package app

import (
	"bytes"
	"context"
	"net/http/httptest"
	"testing"
	"time"
)

func TestOGRenderRecovery(t *testing.T) {
	func() {
		defer func() {
			if recover() == nil {
				t.Fatal("expected render panic")
			}
		}()
		ogCard(t.Context(), "panic", func() []byte { panic("render") })
	}()
	ogCacheMu.Lock()
	_, stuck := ogInflight["panic"]
	ogCacheMu.Unlock()
	if stuck || len(ogRenderSlots) != 0 {
		t.Fatal("failed render retained a slot or inflight entry")
	}
}

func TestOGRenderQueueCancellation(t *testing.T) {
	for i := 0; i < cap(ogRenderSlots); i++ {
		ogRenderSlots <- struct{}{}
		defer func() { <-ogRenderSlots }()
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	ogCard(ctx, "queued", func() []byte { t.Fatal("rendered while at capacity"); return nil })
	ogCacheMu.Lock()
	defer ogCacheMu.Unlock()
	if ogInflight["queued"] != nil {
		t.Fatal("retained canceled render")
	}
}

func TestOGOverload(t *testing.T) {
	if cap(ogRenderSlots) != 1 {
		t.Fatal("expected one render slot")
	}
	ogRenderSlots <- struct{}{}
	defer func() { <-ogRenderSlots }()
	start := time.Now()
	png := ogCard(t.Context(), t.Name(), func() []byte { t.Fatal("rendered at capacity"); return nil })
	if time.Since(start) > 1500*time.Millisecond {
		t.Fatal("slot wait too long")
	}
	rec := httptest.NewRecorder()
	rec.Header().Set("ETag", "real")
	rec.Header().Set("Cache-Control", "public")
	writeOGImage(rec, png)
	if rec.Code != 200 || rec.Header().Get("Content-Type") != "image/jpeg" || rec.Header().Get("Cache-Control") != "no-store" || rec.Header().Get("ETag") != "" || rec.Body.Len() == 0 || !bytes.Equal(rec.Body.Bytes(), ogFallbackJPEG) {
		t.Fatalf("unexpected fallback: %d %v", rec.Code, rec.Header())
	}
	ogCacheMu.Lock()
	defer ogCacheMu.Unlock()
	if _, ok := ogCache[t.Name()]; ok {
		t.Fatal("cached fallback")
	}
}
