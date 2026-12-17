package app

import (
	"context"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// The login semaphore bounds concurrent scrypt work and the queue
// behind it, so a login burst gets retryable 429s instead of
// exhausting container memory.
func TestScryptSemaphoreBoundsWorkAndQueue(t *testing.T) {
	oldSlots, oldWait := scryptSlots, scryptWait
	scryptSlots = make(chan struct{}, 2)
	scryptWait = 50 * time.Millisecond
	defer func() { scryptSlots, scryptWait = oldSlots, oldWait }()

	ctx := context.Background()
	r1, err := acquireScrypt(ctx)
	if err != nil {
		t.Fatal(err)
	}
	r2, err := acquireScrypt(ctx)
	if err != nil {
		t.Fatal(err)
	}
	// Both slots busy: a third caller waits, then gets busy.
	start := time.Now()
	if _, err := acquireScrypt(ctx); !errors.Is(err, errScryptBusy) {
		t.Fatalf("full semaphore must return busy, got %v", err)
	}
	if time.Since(start) < 40*time.Millisecond {
		t.Fatal("caller should wait in the bounded queue before busy")
	}
	// Cancelled callers leave the queue at once.
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := acquireScrypt(cancelled); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled waiter must exit, got %v", err)
	}
	r1()
	r3, err := acquireScrypt(ctx)
	if err != nil {
		t.Fatalf("freed slot must be reusable: %v", err)
	}
	r3()
	r2()
	if scryptWaiters.Load() != 0 {
		t.Fatalf("waiters leaked: %d", scryptWaiters.Load())
	}
}

func TestBadScryptBusyRetryAfter(t *testing.T) {
	rec := httptest.NewRecorder()
	badScryptBusy(rec)
	if rec.Code != 429 {
		t.Fatalf("status %d", rec.Code)
	}
	if rec.Header().Get("Retry-After") == "" {
		t.Fatal("Retry-After missing")
	}
	body := rec.Body.String()
	if !strings.Contains(body, `"code":"busy"`) || !strings.Contains(body, "retryAfterMs") {
		t.Fatalf("busy body missing retry fields: %s", body)
	}
}
