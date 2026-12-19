package app

import (
	"testing"
	"time"
)

// A missing snapshot must not block the panel on the scans: the
// caller gets empty aggregates with computedAt=0 while the first
// refresh runs in the background, then the stored snapshot is
// served (and survives as a plain row, i.e. across deploys).
func TestDashboardSnapshotMissingThenStored(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()

	agg, computedAt := dashboardSnapshot()
	if computedAt != 0 {
		t.Fatalf("missing snapshot computedAt = %d, want 0", computedAt)
	}
	if agg["totalGuests"] != 0 {
		t.Fatalf("missing snapshot totalGuests = %v, want 0", agg["totalGuests"])
	}

	// The async refresh kicked above should land the row.
	deadline := time.Now().Add(5 * time.Second)
	for {
		agg, computedAt = dashboardSnapshot()
		if computedAt != 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("background refresh never stored a snapshot")
		}
		time.Sleep(20 * time.Millisecond)
	}
	if agg["extra"] == nil || agg["series"] == nil {
		t.Fatalf("stored snapshot missing keys: %+v", agg)
	}

	// A stale snapshot is served as-is (stale-while-revalidate),
	// never recomputed on the request path.
	if _, err := sqldb.Exec(
		"UPDATE dashboard_stats SET computed_at = ? WHERE id = 1",
		nowMs()-dashboardStatsTTLMs-1000,
	); err != nil {
		t.Fatal(err)
	}
	_, staleAt := dashboardSnapshot()
	if staleAt == 0 || nowMs()-staleAt < dashboardStatsTTLMs {
		t.Fatalf("stale snapshot not served, computedAt = %d", staleAt)
	}
}
