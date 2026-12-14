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
// on the home page. Counting the window is exact and survives restarts.
//
// A plain window still flickers at the boundary: with demand above the
// quota the count hovers at the cap, one creation ages out, the home
// page flips open, someone takes the slot within a second, and it flips
// shut again with a seconds-long countdown that never pays off. So the
// gate latches: once the window hits the quota it stays shut until a
// whole batch (a tenth of the quota) has aged out, then opens for that
// batch. The countdown then means something, and the home box is
// stable for minutes instead of blinking. The latch lives in settings
// so restarts keep it; transitions only happen at the two thresholds,
// so the status read path and the create transaction cannot disagree
// inside the band between them.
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

type rowExecer interface {
	rowQuerier
	Exec(query string, args ...any) (sql.Result, error)
}

// statusGate reads through the read pool but persists latch transitions
// on the write pool; the create path passes its transaction instead.
type statusGate struct{}

func (statusGate) QueryRow(query string, args ...any) *sql.Row {
	return sqldbRead.QueryRow(query, args...)
}

func (statusGate) Exec(query string, args ...any) (sql.Result, error) {
	return sqldb.Exec(query, args...)
}

// hourlyBatch is how many slots must free up before a latched gate
// reopens: a tenth of the quota (50 at the current 500/hour).
func hourlyBatch(quota int) int {
	if b := quota / 10; b > 1 {
		return b
	}
	return 1
}

// hourlyGateIn reports when creation reopens under the hourly cap:
// 0 while creation is open, otherwise the moment a whole batch has
// aged out of the window. See the latch note at the top of the file.
func hourlyGateIn(q rowExecer, quota int, now, windowMs int64) int64 {
	if quota <= 0 {
		return 0
	}
	windowStart := now - windowMs
	var resetRaw string
	if err := q.QueryRow(
		"SELECT value FROM settings WHERE key = 'hourly_reset_at'").Scan(&resetRaw); err == nil {
		if resetAt, err := strconv.ParseInt(strings.TrimSpace(resetRaw), 10, 64); err == nil && resetAt > windowStart {
			windowStart = resetAt
		}
	}
	var n int
	if err := q.QueryRow(
		"SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at > ?",
		windowStart).Scan(&n); err != nil {
		return 0
	}
	latched := false
	var v string
	if err := q.QueryRow(
		"SELECT value FROM settings WHERE key = 'hourly_latched'").Scan(&v); err == nil {
		latched = v == "1"
	}
	target := quota - hourlyBatch(quota)
	setLatch := func(on bool) {
		val := "0"
		if on {
			val = "1"
		}
		_, _ = q.Exec(
			"INSERT INTO settings (key, value) VALUES ('hourly_latched', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
			val)
	}
	if !latched {
		if n < quota {
			return 0
		}
		setLatch(true)
		latched = true
	}
	if n <= target {
		setLatch(false)
		return 0
	}
	// Latched and still above the reopen target: reopens when the
	// (n-target)th oldest creation in the window ages out, i.e. the
	// one at offset n-target-1.
	var oldest int64
	if err := q.QueryRow(
		"SELECT created_at FROM sofreh WHERE page = 0 AND created_at > ? ORDER BY created_at ASC LIMIT 1 OFFSET ?",
		windowStart, n-target-1).Scan(&oldest); err != nil {
		return now + windowMs
	}
	return oldest + windowMs
}

func hourlyRetryAt() int64 {
	return hourlyGateIn(statusGate{}, hourlyCap(), nowMs(), hourlyWindowMs)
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
	windowStart := now - hourlyWindowMs
	if raw := getSetting("hourly_reset_at"); raw != nil {
		if resetAt, err := strconv.ParseInt(strings.TrimSpace(*raw), 10, 64); err == nil && resetAt > windowStart {
			windowStart = resetAt
		}
	}
	var lastHour, referralLastHour, referralTotal, total int
	_ = sqldbRead.QueryRow(`SELECT
		(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at > ?),
		(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND referrer_id IS NOT NULL AND created_at > ?),
		(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND referrer_id IS NOT NULL),
		(SELECT COUNT(*) FROM sofreh WHERE page = 0)`,
		windowStart, windowStart).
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
