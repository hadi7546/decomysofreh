package app

import (
	"sync"
	"sync/atomic"
	"testing"
)

func TestColdReportSharedByConcurrentReaders(t *testing.T) {
	var cache swrCache[int]
	var calls atomic.Int32
	var readers sync.WaitGroup
	var started sync.WaitGroup
	started.Add(12)
	release := make(chan struct{})
	for range 12 {
		readers.Go(func() {
			started.Done()
			got := cache.get(60000, func() int {
				calls.Add(1)
				<-release
				return 42
			})
			if got != 42 {
				t.Errorf("got %d", got)
			}
		})
	}
	started.Wait()
	close(release)
	readers.Wait()
	if calls.Load() != 1 {
		t.Fatalf("cold queries = %d, want 1", calls.Load())
	}
}
