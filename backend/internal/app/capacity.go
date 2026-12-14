package app

import (
	"crypto/subtle"
	"math"
	"strconv"
	"strings"
	"sync"
)

// Capacity control: only sofreh creation is ever limited, guests placing
// items are always free. The admin picks a mode without a deploy:
//
//	open    creation open (the total max_sofrehs cap still applies)
//	hourly  token bucket, hourly_cap creations per hour, bucket holds
//	        at most twice the hourly quota
//	invite  creation needs the admin-set invite code
//	closed  creation closed
//
// Defaults (no settings rows) are open with no hourly cap, which is
// exactly the behaviour before this existed.
const (
	modeOpen   = "open"
	modeHourly = "hourly"
	modeInvite = "invite"
	modeClosed = "closed"
)

func createMode() string {
	raw := getSetting("create_mode")
	if raw == nil {
		return modeOpen
	}
	switch strings.TrimSpace(*raw) {
	case modeHourly, modeInvite, modeClosed:
		return strings.TrimSpace(*raw)
	default:
		return modeOpen
	}
}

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

func inviteCode() string {
	raw := getSetting("invite_code")
	if raw == nil {
		return ""
	}
	return strings.TrimSpace(*raw)
}

// ── Token bucket ────────────────────────────────────────────────────

// bucket is the in-memory hourly limiter (single backend instance).
// It refills at quota tokens per hour and never holds more than twice
// the quota, so a quiet spell cannot bank an unbounded burst.
type tokenBucket struct {
	mu       sync.Mutex
	quota    int
	tokens   float64
	lastMs   int64
	seeded   bool
}

var createBucket tokenBucket

func (b *tokenBucket) refillLocked(now int64) {
	if b.quota <= 0 {
		return
	}
	if now > b.lastMs {
		b.tokens += float64(now-b.lastMs) / 3_600_000 * float64(b.quota)
		if max := float64(2 * b.quota); b.tokens > max {
			b.tokens = max
		}
		b.lastMs = now
	}
}

// ensureLocked (re)seeds the bucket when the quota first appears or
// changes. Seeding counts creations from the last hour in the DB, so a
// restart or a quota change does not hand out a fresh hour of quota.
func (b *tokenBucket) ensureLocked(quota int, now int64, createdLastHour int) {
	if b.seeded && b.quota == quota {
		b.refillLocked(now)
		return
	}
	b.quota = quota
	b.tokens = math.Max(0, math.Min(float64(2*quota), float64(quota-createdLastHour)))
	b.lastMs = now
	b.seeded = true
}

// retryAtLocked is when the next token lands; 0 if one is available.
func (b *tokenBucket) retryAtLocked(now int64) int64 {
	if b.quota <= 0 || b.tokens >= 1 {
		return 0
	}
	waitMs := (1 - b.tokens) / float64(b.quota) * 3_600_000
	return now + int64(math.Ceil(waitMs))
}

func creationsLastHour() int {
	var n int
	_ = sqldbRead.QueryRow(
		"SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at > ?",
		nowMs()-3_600_000).Scan(&n)
	return n
}

// hourlyRetryAt reports when creation reopens under the hourly cap;
// 0 means a token is available (or no cap applies).
func hourlyRetryAt() int64 {
	quota := hourlyCap()
	if quota <= 0 {
		return 0
	}
	now := nowMs()
	createBucket.mu.Lock()
	defer createBucket.mu.Unlock()
	createBucket.ensureLocked(quota, now, creationsLastHour())
	return createBucket.retryAtLocked(now)
}

// consumeHourlyToken spends one token. Called from createSofreh under
// createMu, so concurrent creates cannot overshoot the quota.
func consumeHourlyToken() (retryAt int64, ok bool) {
	quota := hourlyCap()
	if quota <= 0 {
		return 0, true
	}
	now := nowMs()
	createBucket.mu.Lock()
	defer createBucket.mu.Unlock()
	createBucket.ensureLocked(quota, now, creationsLastHour())
	if createBucket.tokens < 1 {
		return createBucket.retryAtLocked(now), false
	}
	createBucket.tokens--
	return 0, true
}

func refundHourlyToken() {
	createBucket.mu.Lock()
	defer createBucket.mu.Unlock()
	if createBucket.quota > 0 {
		createBucket.tokens = math.Min(float64(2*createBucket.quota), createBucket.tokens+1)
	}
}

// resetCreateBucket drops the in-memory bucket; the next check reseeds
// from the DB. Used after the admin changes the quota.
func resetCreateBucket() {
	createBucket.mu.Lock()
	defer createBucket.mu.Unlock()
	createBucket.seeded = false
}

// ── Creation gate ───────────────────────────────────────────────────

type gateResult int

const (
	gateOK gateResult = iota
	gateTotalFull
	gateHourlyFull
	gateInviteNeeded
	gateClosed
)

// checkCreationGate is the read-only pre-check (home status, early exit
// in the create handler). The authoritative check runs again inside
// createSofreh under createMu, where the hourly token is consumed.
func checkCreationGate() (gateResult, int64) {
	switch createMode() {
	case modeClosed:
		return gateClosed, 0
	case modeInvite:
		if sofrehCapReachedCached() {
			return gateTotalFull, 0
		}
		return gateInviteNeeded, 0
	case modeHourly:
		if sofrehCapReachedCached() {
			return gateTotalFull, 0
		}
		if retryAt := hourlyRetryAt(); retryAt > 0 {
			return gateHourlyFull, retryAt
		}
		return gateOK, 0
	default:
		if sofrehCapReachedCached() {
			return gateTotalFull, 0
		}
		return gateOK, 0
	}
}

func inviteCodeOK(given string) bool {
	want := inviteCode()
	if want == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(strings.TrimSpace(given)), []byte(want)) == 1
}

// ── Admin stats: R estimate ─────────────────────────────────────────

type CapacityStats struct {
	Mode              string  `json:"mode"`
	HourlyCap         int     `json:"hourlyCap"`
	InviteCode        string  `json:"inviteCode"`
	CreationsLastHour int     `json:"creationsLastHour"`
	ReferralLastHour  int     `json:"referralLastHour"`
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
		now-3_600_000, now-3_600_000).
		Scan(&lastHour, &referralLastHour, &referralTotal, &total)
	r := 0.0
	if total > 0 {
		r = float64(referralTotal) / float64(total)
	}
	return CapacityStats{
		Mode:              createMode(),
		HourlyCap:         hourlyCap(),
		InviteCode:        inviteCode(),
		CreationsLastHour: lastHour,
		ReferralLastHour:  referralLastHour,
		R:                 r,
	}
}
