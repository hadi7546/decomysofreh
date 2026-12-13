package app

import "testing"

func TestEtaSeconds(t *testing.T) {
	if etaSeconds(100, 0, 1) != nil {
		t.Fatal("unlimited must have no eta")
	}
	if etaSeconds(100, 100, 1) != nil {
		t.Fatal("full must have no eta")
	}
	if etaSeconds(50, 100, 0) != nil {
		t.Fatal("zero rate must have no eta")
	}
	if eta := etaSeconds(50, 100, 0.5); eta == nil || *eta != 100 {
		t.Fatalf("eta = %v, want 100", eta)
	}
}

func TestRequestCounterWindows(t *testing.T) {
	reqCounter.mu.Lock()
	reqCounter.secs = [rateBuckets]int64{}
	reqCounter.ns = [rateBuckets]int64{}
	reqCounter.mu.Unlock()
	now := int64(1_800_000_000)
	for i := 0; i < 30; i++ {
		countRequest(now - 30)
	}
	for i := 0; i < 120; i++ {
		countRequest(now - 240)
	}
	for i := 0; i < 600; i++ {
		countRequest(now - 1800)
	}
	if got := requestsInWindow(now, 60); got != 30 {
		t.Fatalf("1m = %d, want 30", got)
	}
	if got := requestsInWindow(now, 300); got != 150 {
		t.Fatalf("5m = %d, want 150", got)
	}
	if got := requestsInWindow(now, 3600); got != 750 {
		t.Fatalf("60m = %d, want 750", got)
	}
	rw := rateWindow(30, 150, 750)
	if rw.PerSec != 0.5 || rw.PerMin != 30 {
		t.Fatalf("rates = %v/%v, want 0.5/30", rw.PerSec, rw.PerMin)
	}
}
