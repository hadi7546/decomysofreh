package app

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

// In-memory sliding-window tables (guard.ts), per process. Insertion order
// is tracked so the 50k-key cap evicts the oldest-inserted bucket first
// (JS Map semantics) instead of flushing the whole table.
const guardMaxEntries = 50_000

type hitTable struct {
	mu    sync.Mutex
	lists map[string][]int64
	order []string // insertion order of keys currently in lists
}

func newHitTable() *hitTable { return &hitTable{lists: map[string][]int64{}} }

// setLocked stores list under key, recording first-insertion order.
// Caller holds t.mu.
func (t *hitTable) setLocked(key string, list []int64) {
	if _, ok := t.lists[key]; !ok {
		t.order = append(t.order, key)
	}
	t.lists[key] = list
}

// evictOldestLocked mirrors guard.ts evictOldest: while size > cap, drop
// the oldest-inserted key. Called BEFORE inserting a new key, exactly like
// Node, so the table can transiently hold cap+1 entries. Caller holds t.mu.
func (t *hitTable) evictOldestLocked() {
	for len(t.lists) > guardMaxEntries && len(t.order) > 0 {
		oldest := t.order[0]
		t.order = t.order[1:]
		delete(t.lists, oldest)
	}
	// keep the order slice from growing without bound across evictions
	if cap(t.order) > 4*guardMaxEntries && len(t.order) < 2*guardMaxEntries {
		t.order = append([]string(nil), t.order...)
	}
}

var hits = newHitTable()

// scrypt is memory-hard: each concurrent verification holds about
// 16 MiB (~128 MiB for eight concurrent logins). An unbounded
// login burst can therefore exhaust the backend
// container long before CPU becomes the limit. Bound both the work in
// flight and the queue behind it; excess callers get a retryable 429
// instead of piling up goroutines and connections.
const (
	scryptMaxConcurrent = 8
	scryptMaxWaiters    = 192
)

var (
	scryptSlots   = make(chan struct{}, scryptMaxConcurrent)
	scryptWaiters atomic.Int64
	scryptWait    = 12 * time.Second
	errScryptBusy = errors.New("scrypt queue full")
	// Admin login gets its own tiny lane: it must never queue behind
	// an owner-login burst (24 running + up to 192 waiting, each
	// scrypt ~1-2s wall under the CPU cap), which made admin entry
	// take many seconds exactly when the site was busiest. Two slots
	// cost ~32 MiB worst case; admin attempts are already bounded by
	// the secret slug and the login lockout reservation.
	adminScryptSlots = make(chan struct{}, 2)
)

func acquireScrypt(ctx context.Context) (func(), error) {
	select {
	case scryptSlots <- struct{}{}:
		return func() { <-scryptSlots }, nil
	default:
	}
	if scryptWaiters.Add(1) > scryptMaxWaiters {
		scryptWaiters.Add(-1)
		return nil, errScryptBusy
	}
	defer scryptWaiters.Add(-1)
	timer := time.NewTimer(scryptWait)
	defer timer.Stop()
	select {
	case scryptSlots <- struct{}{}:
		return func() { <-scryptSlots }, nil
	case <-timer.C:
		return nil, errScryptBusy
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// acquireAdminScrypt takes a slot from the admin-only lane. It never
// waits behind owner logins; it only waits if two admin verifications
// are already running.
func acquireAdminScrypt(ctx context.Context) (func(), error) {
	select {
	case adminScryptSlots <- struct{}{}:
		return func() { <-adminScryptSlots }, nil
	default:
	}
	timer := time.NewTimer(scryptWait)
	defer timer.Stop()
	select {
	case adminScryptSlots <- struct{}{}:
		return func() { <-adminScryptSlots }, nil
	case <-timer.C:
		return nil, errScryptBusy
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// badScryptBusy answers a retryable overload response. Retry-After is
// estimated from the bounded queue at the measured sustainable login
// rate (about 12/s), with a small floor so clients do not spin.
func badScryptBusy(w http.ResponseWriter) {
	secs := int(scryptWaiters.Load())/12 + 2
	if secs > 15 {
		secs = 15
	}
	w.Header().Set("Retry-After", strconv.Itoa(secs))
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 429, map[string]any{
		"error":        "سرور شلوغه، چند ثانیه دیگه دوباره امتحان کن.",
		"code":         "busy",
		"retryAfterMs": secs * 1000,
	})
}

// rateLimited mirrors guard.ts: sliding window keyed bucket:ip; a rejected
// hit is NOT recorded (and the pruned list is not stored back), so rejected
// requests never extend the window.
func rateLimited(r *http.Request, bucket string, max int, windowMs int64) bool {
	key := bucket + ":" + clientIP(r)
	now := nowMs()
	hits.mu.Lock()
	defer hits.mu.Unlock()
	var list []int64
	for _, t := range hits.lists[key] {
		if now-t < windowMs {
			list = append(list, t)
		}
	}
	if len(list) >= max {
		return true
	}
	list = append(list, now)
	if _, ok := hits.lists[key]; !ok {
		hits.evictOldestLocked()
	}
	hits.setLocked(key, list)
	return false
}

// clientIP: the reverse proxy sets x-real-ip and overwrites
// x-forwarded-for, so x-real-ip (trimmed) is the only header trusted; a
// client-supplied x-forwarded-for is ignored outright.
func clientIP(r *http.Request) string {
	if v := strings.TrimSpace(r.Header.Get("X-Real-IP")); v != "" {
		return v
	}
	return "local"
}

// Login lock: per (IP, account) 5 fails / 15 min, plus a global per-account
// backstop of 50 fails / 15 min (account = sofreh id, or "admin"), so one
// attacker cannot lock out every other IP but a distributed attack stops.
var fails = newHitTable()

const (
	loginWindowMs    = 15 * 60 * 1000
	loginPairLimit   = 5
	loginGlobalLimit = 50
)

func pairKey(r *http.Request, account string) string {
	return "pair:" + clientIP(r) + ":" + account
}
func globalKey(account string) string { return "global:" + account }

// recentFailsLocked returns the unexpired fail stamps for key (a copy).
// Caller holds fails.mu.
func recentFailsLocked(key string) []int64 {
	now := nowMs()
	var out []int64
	for _, t := range fails.lists[key] {
		if now-t < loginWindowMs {
			out = append(out, t)
		}
	}
	return out
}

func loginLocked(r *http.Request, account string) bool {
	fails.mu.Lock()
	defer fails.mu.Unlock()
	return len(recentFailsLocked(pairKey(r, account))) >= loginPairLimit ||
		len(recentFailsLocked(globalKey(account))) >= loginGlobalLimit
}

// noteLoginFail records a fail in both lists (shape-invalid credentials,
// no lock re-check).
func noteLoginFail(r *http.Request, account string) {
	fails.mu.Lock()
	defer fails.mu.Unlock()
	pk, gk := pairKey(r, account), globalKey(account)
	if _, ok := fails.lists[pk]; !ok {
		fails.evictOldestLocked()
	} else if _, ok := fails.lists[gk]; !ok {
		fails.evictOldestLocked()
	}
	for _, key := range []string{pk, gk} {
		fails.setLocked(key, append(recentFailsLocked(key), nowMs()))
	}
}

// beginLoginAttempt reserves a login attempt BEFORE the expensive scrypt:
// re-checks the lock, then records a stamp in both lists so parallel
// attempts cannot all slip past loginLocked. ok=false means already locked
// (caller answers 429). On success the caller clears the reservation with
// clearLoginAttempt; on failure it simply stays as the recorded fail.
func beginLoginAttempt(r *http.Request, account string) (stamp int64, ok bool) {
	fails.mu.Lock()
	defer fails.mu.Unlock()
	pk, gk := pairKey(r, account), globalKey(account)
	if len(recentFailsLocked(pk)) >= loginPairLimit ||
		len(recentFailsLocked(gk)) >= loginGlobalLimit {
		return 0, false
	}
	stamp = nowMs()
	if _, ok := fails.lists[pk]; !ok {
		fails.evictOldestLocked()
	} else if _, ok := fails.lists[gk]; !ok {
		fails.evictOldestLocked()
	}
	for _, key := range []string{pk, gk} {
		fails.setLocked(key, append(recentFailsLocked(key), stamp))
	}
	return stamp, true
}

// clearLoginAttempt removes the first occurrence of stamp from both lists.
func clearLoginAttempt(r *http.Request, account string, stamp int64) {
	fails.mu.Lock()
	defer fails.mu.Unlock()
	for _, key := range []string{pairKey(r, account), globalKey(account)} {
		list := recentFailsLocked(key)
		for i, t := range list {
			if t == stamp {
				list = append(list[:i], list[i+1:]...)
				break
			}
		}
		fails.setLocked(key, list)
	}
}

// strip control and bidi-override chars, like guard.ts cleanText
func stripBadRunes(s string) string {
	var b strings.Builder
	for _, r := range s {
		if (r >= 0x0000 && r <= 0x0008) || (r >= 0x000B && r <= 0x001F) || r == 0x007F ||
			(r >= 0x202A && r <= 0x202E) || (r >= 0x2066 && r <= 0x2069) {
			continue
		}
		b.WriteRune(r)
	}
	return b.String()
}

// cleanText mirrors guard.ts: NFC, strip control/bidi, collapse spaces;
// null (ok=false) if empty or longer than max CODE POINTS.
func cleanText(v any, max int, multiline bool) (string, bool) {
	s, ok := v.(string)
	if !ok {
		return "", false
	}
	s = norm.NFC.String(s)
	s = stripBadRunes(s)
	if multiline {
		s = collapseNewlines(s)
		s = collapseSpacesTabs(s)
	} else {
		s = collapseAllSpace(s)
	}
	s = strings.TrimSpace(s)
	if s == "" || utf8.RuneCountInString(s) > max {
		return "", false
	}
	return s, true
}

func collapseAllSpace(s string) string {
	var b strings.Builder
	inSpace := false
	for _, r := range s {
		if unicode.IsSpace(r) {
			if !inSpace {
				b.WriteRune(' ')
				inSpace = true
			}
			continue
		}
		inSpace = false
		b.WriteRune(r)
	}
	return b.String()
}

func collapseSpacesTabs(s string) string {
	var b strings.Builder
	inSpace := false
	for _, r := range s {
		if r == ' ' || r == '\t' {
			if !inSpace {
				b.WriteRune(' ')
				inSpace = true
			}
			continue
		}
		inSpace = false
		b.WriteRune(r)
	}
	return b.String()
}

func collapseNewlines(s string) string {
	// \n{3,} -> \n\n
	var b strings.Builder
	run := 0
	flush := func() {
		if run == 0 {
			return
		}
		if run >= 3 {
			b.WriteString("\n\n")
		} else {
			for i := 0; i < run; i++ {
				b.WriteByte('\n')
			}
		}
		run = 0
	}
	for _, r := range s {
		if r == '\n' {
			run++
			continue
		}
		flush()
		b.WriteRune(r)
	}
	flush()
	return b.String()
}

func cleanName(v any) (string, bool) { return cleanText(v, 40, false) }
