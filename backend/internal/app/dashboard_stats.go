package app

// Persistent dashboard snapshot: the analytical summary aggregates
// (a dozen scans over item/sofreh, ~10s cold on production) are
// precomputed in the background and stored as one row in SQLite, so
// opening the admin panel only reads a ready-made payload. The
// snapshot survives deploys (unlike the old in-memory SWR cache,
// whose cold first login paid the full scan). Refresh is on
// demand only: when a request finds the snapshot stale (5+
// minutes) it serves the previous snapshot and refreshes in the
// background (stale-while-revalidate), never on a blind timer.
// Refresh is singleflight
// and the replace is one atomic upsert, so readers never see a
// half-written snapshot and a failed refresh keeps the old one.

import (
	"encoding/json"
	"log"
	"sync"
)

const dashboardStatsTTLMs = 300_000 // 5 minutes

var dashboardStatsMu sync.Mutex
var dashboardStatsDone chan struct{}

// dashboardSnapshot returns the stored aggregates plus when they
// were computed (ms). It never runs the scans itself: a missing or
// stale snapshot kicks a background refresh and the caller gets the
// previous snapshot, or empty aggregates with computedAt=0 while
// the very first refresh is still running.
func dashboardSnapshot() (map[string]any, int64) {
	var payload string
	var computedAt int64
	err := sqldbRead.QueryRow(
		"SELECT payload, computed_at FROM dashboard_stats WHERE id = 1",
	).Scan(&payload, &computedAt)
	if err != nil {
		refreshDashboardStatsAsync()
		return emptySummaryAggregates(), 0
	}
	if nowMs()-computedAt >= dashboardStatsTTLMs {
		refreshDashboardStatsAsync()
	}
	agg := map[string]any{}
	if json.Unmarshal([]byte(payload), &agg) != nil {
		refreshDashboardStatsAsync()
		return emptySummaryAggregates(), 0
	}
	return agg, computedAt
}

// emptySummaryAggregates keeps the summary props shape intact while
// the first snapshot is being computed, so the panel renders with
// zeros instead of blocking or crashing.
func emptySummaryAggregates() map[string]any {
	return map[string]any{
		"extra":       AdminExtraStats{},
		"totalGuests": 0,
		"itemTypes":   []ItemKindCount{},
		"designs":     []DesignCount{},
		"top":         []any{},
		"topGuests":   []TopGuest{},
		"referrals":   ReferralStats{},
		"series":      []AdminDay{},
	}
}

// refreshDashboardStatsAsync starts one background refresh unless
// one is already running (singleflight).
func refreshDashboardStatsAsync() {
	if readOnly {
		return
	}
	dashboardStatsMu.Lock()
	if dashboardStatsDone != nil {
		dashboardStatsMu.Unlock()
		return
	}
	done := make(chan struct{})
	dashboardStatsDone = done
	dashboardStatsMu.Unlock()
	go func() {
		defer func() {
			dashboardStatsMu.Lock()
			dashboardStatsDone = nil
			close(done)
			dashboardStatsMu.Unlock()
		}()
		if err := refreshDashboardStats(); err != nil {
			log.Printf("dashboard stats refresh: %v", err)
		}
	}()
}

// refreshDashboardStats computes the aggregates sequentially (one
// scan at a time, like before) and atomically replaces the stored
// snapshot. On any error the previous snapshot stays untouched.
func refreshDashboardStats() error {
	agg := summaryAggregates()
	payload, err := json.Marshal(agg)
	if err != nil {
		return err
	}
	_, err = sqldb.Exec(`
		INSERT INTO dashboard_stats (id, payload, computed_at) VALUES (1, ?, ?)
		ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, computed_at = excluded.computed_at`,
		string(payload), nowMs())
	return err
}
