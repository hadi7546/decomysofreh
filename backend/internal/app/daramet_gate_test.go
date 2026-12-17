package app

import (
	"context"
	"testing"
	"time"
)

func TestDarametGateRateAndBackoff(t *testing.T) {
	now := time.Unix(1000, 0)
	var slept []time.Duration
	g := &darametGate{
		now:   func() time.Time { return now },
		sleep: func(d time.Duration) { slept = append(slept, d); now = now.Add(d) },
	}
	ctx := context.Background()
	if err := g.acquire(ctx); err != nil {
		t.Fatal(err)
	}
	if err := g.acquire(ctx); err != nil {
		t.Fatal(err)
	}
	if len(slept) != 1 || slept[0] != darametMinInterval {
		t.Fatalf("second call must wait %s, slept %v", darametMinInterval, slept)
	}
	// 25/min ceiling: interval must keep us under Daramet's 30/min cap.
	if darametMinInterval < 2*time.Second {
		t.Fatal("interval too small for 30/min cap")
	}
	// 429 backs off and acquire fails fast instead of queueing.
	g.noteStatus(429, 0)
	if err := g.acquire(ctx); err != errDarametRateLimited {
		t.Fatalf("during backoff acquire must fail fast, got %v", err)
	}
	now = now.Add(31 * time.Second)
	if err := g.acquire(ctx); err != nil {
		t.Fatal(err)
	}
	// Second 429 doubles the backoff; Retry-After wins when larger.
	g.noteStatus(429, 0)
	if g.backoff != 60*time.Second {
		t.Fatalf("backoff must double, got %s", g.backoff)
	}
	g.noteStatus(200, 0)
	if g.backoff != 0 {
		t.Fatal("success must reset backoff")
	}
	g.noteStatus(429, 3*time.Minute)
	if until := g.backoffUntil.Sub(now); until != 3*time.Minute {
		t.Fatalf("Retry-After must win, got %s", until)
	}
}
