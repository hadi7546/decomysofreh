package app

import (
	"context"
	"testing"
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
