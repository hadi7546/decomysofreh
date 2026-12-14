package app

import (
	"database/sql"
	"strconv"
	"strings"
)

// Capacity control: only sofreh creation is ever limited, guests placing
// items are always free. Two caps, both admin-editable without a deploy:
//
//	max_sofrehs  total logical sofrehs (0 = unlimited)
//	hourly_cap   creations in any rolling hour (0 = unlimited)
//
// The hourly cap is a sliding window counted from the DB, not an
// in-memory token bucket. The bucket it replaces banked up to twice the
// quota during quiet spells (so one hour could see 2x the cap), lost its
// state on every restart and quota save, and flipped hourlyFull on and
// off every few seconds as single tokens refilled, which read as broken
// on the home page. Counting the window is exact, survives restarts,
// and reopens gradually as old creations age out of the window.
const hourlyWindowMs = 3_600_000

// Hourly creation quota; 0 or missing = no hourly limit.
func hourlyCap() int {
	raw := getSetting("hourly_cap")
	if raw == nil {
		return 0
	}
	n, err := strconv.Atoi(strings.TrimSpace(*raw))
	if err != nil || n < 0 {
		return 0
	}
	return n
}

type rowQuerier interface {
	QueryRow(query string, args ...any) *sql.Row
}

// hourlyRetryAtIn reports when creation reopens under the hourly cap:
// 0 while fewer than quota sofrehs were created in the last window,
// otherwise the moment enough of them age out. Runs on the read pool
// for status, and inside the create transaction for the real check.
func hourlyRetryAtIn(q rowQuerier, quota int, now, windowMs int64) int64 {
	if quota <= 0 {
		return 0
	}
	var n int
	if err := q.QueryRow(
		"SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at > ?",
		now-windowMs).Scan(&n); err != nil || n < quota {
		return 0
	}
	// Reopens when the (n-quota+1)th oldest creation in the window
	// ages out, i.e. the one at offset n-quota.
	var oldest int64
	if err := q.QueryRow(
		"SELECT created_at FROM sofreh WHERE page = 0 AND created_at > ? ORDER BY created_at ASC LIMIT 1 OFFSET ?",
		now-windowMs, n-quota).Scan(&oldest); err != nil {
		return now + windowMs
	}
	return oldest + windowMs
}

func hourlyRetryAt() int64 {
	return hourlyRetryAtIn(sqldbRead, hourlyCap(), nowMs(), hourlyWindowMs)
}

// ── Creation gate ───────────────────────────────────────────────────

type gateResult int

const (
	gateOK gateResult = iota
	gateTotalFull
	gateHourlyFull
)

// checkCreationGate is the read-only pre-check (home status, early exit
// in the create handler). The authoritative check runs again inside
// createSofreh's transaction under createMu.
func checkCreationGate() (gateResult, int64) {
	if sofrehCapReachedCached() {
		return gateTotalFull, 0
	}
	if retryAt := hourlyRetryAt(); retryAt > 0 {
		return gateHourlyFull, retryAt
	}
	return gateOK, 0
}

// ── Admin stats: R estimate ─────────────────────────────────────────

type CapacityStats struct {
	HourlyCap         int `json:"hourlyCap"`
	CreationsLastHour int `json:"creationsLastHour"`
	ReferralLastHour  int `json:"referralLastHour"`
	// R is referral-created sofrehs per sofreh overall: how many new
	// sofrehs each existing one has brought in through its link.
	R float64 `json:"r"`
}

func capacityStats() CapacityStats {
	now := nowMs()
	var lastHour, referralLastHour, referralTotal, total int
	_ = sqldbRead.QueryRow(`SELECT
		(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at > ?),
		(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND referrer_id IS NOT NULL AND created_at > ?),
		(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND referrer_id IS NOT NULL),
		(SELECT COUNT(*) FROM sofreh WHERE page = 0)`,
		now-hourlyWindowMs, now-hourlyWindowMs).
		Scan(&lastHour, &referralLastHour, &referralTotal, &total)
	r := 0.0
	if total > 0 {
		r = float64(referralTotal) / float64(total)
	}
	return CapacityStats{
		HourlyCap:         hourlyCap(),
		CreationsLastHour: lastHour,
		ReferralLastHour:  referralLastHour,
		R:                 r,
	}
}
