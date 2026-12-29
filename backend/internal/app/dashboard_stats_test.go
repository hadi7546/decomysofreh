package app

import "testing"

// A missing snapshot must not block the panel on the scans: the
// caller gets empty aggregates with computedAt=0 while the first
// refresh runs in the background, then the stored snapshot is
// served (and survives as a plain row, i.e. across deploys).
func TestDashboardSnapshotMissingThenStored(t *testing.T) {
	setupTicketTest(t)
	waitForRefresh := func() {
		dashboardStatsMu.Lock()
		done := dashboardStatsDone
		dashboardStatsMu.Unlock()
		if done != nil {
			<-done
		}
	}
	// Join any refresh even if an earlier assertion fails, before the
	// test fixture closes and restores the global database handles.
	t.Cleanup(waitForRefresh)

	agg, computedAt := dashboardSnapshot()
	if computedAt != 0 {
		t.Fatalf("missing snapshot computedAt = %d, want 0", computedAt)
	}
	if agg["totalGuests"] != 0 {
		t.Fatalf("missing snapshot totalGuests = %v, want 0", agg["totalGuests"])
	}

	waitForRefresh()
	agg, computedAt = dashboardSnapshot()
	if computedAt == 0 {
		t.Fatal("background refresh never stored a snapshot")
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
	waitForRefresh()
	_, refreshedAt := dashboardSnapshot()
	if refreshedAt <= staleAt || nowMs()-refreshedAt >= dashboardStatsTTLMs {
		t.Fatalf("snapshot was not refreshed, computedAt = %d", refreshedAt)
	}

}
