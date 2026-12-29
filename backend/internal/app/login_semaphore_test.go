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

// Admin verification must not queue behind a full owner-login
// semaphore: its lane stays available while every owner slot is busy.
func TestAdminScryptLaneBypassesOwnerQueue(t *testing.T) {
	oldSlots, oldAdmin := scryptSlots, adminScryptSlots
	scryptSlots = make(chan struct{}, 1)
	adminScryptSlots = make(chan struct{}, 1)
	defer func() { scryptSlots, adminScryptSlots = oldSlots, oldAdmin }()

	ctx := context.Background()
	owner, err := acquireScrypt(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer owner()
	start := time.Now()
	admin, err := acquireAdminScrypt(ctx)
	if err != nil {
		t.Fatalf("admin lane must stay open: %v", err)
	}
	if time.Since(start) > 100*time.Millisecond {
		t.Fatal("admin lane waited behind owner queue")
	}
	admin()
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

// Concurrent reservations must enforce the same account/IP limit as
// sequential attempts, before any expensive password verification starts.
func TestConcurrentLoginReservations(t *testing.T) {
	previous := fails
	fails = newHitTable()
	t.Cleanup(func() { fails = previous })
	const account = "reservation-test"
	r := httptest.NewRequest("POST", "/", nil)
	start := make(chan struct{})
	results := make(chan int64, 3*loginPairLimit)
	for range cap(results) {
		go func() {
			<-start
			stamp, ok := beginLoginAttempt(r, account)
			if !ok {
				stamp = 0
			}
			results <- stamp
		}()
	}
	close(start)
	var stamps []int64
	for range cap(results) {
		if stamp := <-results; stamp != 0 {
			stamps = append(stamps, stamp)
		}
	}
	if len(stamps) != loginPairLimit || !loginLocked(r, account) {
		t.Fatalf("reserved %d attempts, expected exactly %d", len(stamps), loginPairLimit)
	}
	clearLoginAttempt(r, account, stamps[0])
	if _, ok := beginLoginAttempt(r, account); !ok || !loginLocked(r, account) {
		t.Fatal("clearing a successful attempt must free exactly one reservation")
	}
}
