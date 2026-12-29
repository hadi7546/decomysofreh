package app

import (
	"net/http"
	"sync"
	"time"
)

// Rolling request counter: one bucket per second for the last hour. Counts every request that reaches the Go backend (Next
// static assets and CDN images never get here), except the rates
// endpoint itself so the dashboard poll does not inflate the number.
const rateBuckets = 3600

var reqCounter struct {
	mu   sync.Mutex
	secs [rateBuckets]int64
	ns   [rateBuckets]int64
}

func countRequest(nowSec int64) {
	reqCounter.mu.Lock()
	i := nowSec % rateBuckets
	if reqCounter.secs[i] != nowSec {
		reqCounter.secs[i] = nowSec
		reqCounter.ns[i] = 0
	}
	reqCounter.ns[i]++
	reqCounter.mu.Unlock()
}

func requestsInWindow(nowSec, windowSec int64) int64 {
	reqCounter.mu.Lock()
	defer reqCounter.mu.Unlock()
	var total int64
	for i := 0; i < rateBuckets; i++ {
		if s := reqCounter.secs[i]; s > nowSec-windowSec && s <= nowSec {
			total += reqCounter.ns[i]
		}
	}
	return total
}

func requestCounter(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/page/admin/rates" {
			countRequest(time.Now().Unix())
		}
		next.ServeHTTP(w, r)
	})
}

// RateWindow is one metric over the last 1, 5 and 60 minutes.
// PerSec/PerMin come from the 5 minute window: stable enough to
// read, fresh enough to act on.
type RateWindow struct {
	Count1m  int64   `json:"count1m"`
	Count5m  int64   `json:"count5m"`
	Count60m int64   `json:"count60m"`
	PerSec   float64 `json:"perSec"`
	PerMin   float64 `json:"perMin"`
}

func rateWindow(c1, c5, c60 int64) RateWindow {
	return RateWindow{
		Count1m:  c1,
		Count5m:  c5,
		Count60m: c60,
		PerSec:   float64(c5) / 300,
		PerMin:   float64(c5) / 5,
	}
}

type AdminRates struct {
	Requests   RateWindow `json:"requests"`
	Items      RateWindow `json:"items"`
	Sofrehs    RateWindow `json:"sofrehs"`
	Count      int        `json:"count"`
	MaxSofrehs int        `json:"maxSofrehs"`
	Remaining  int        `json:"remaining"`
	Full       bool       `json:"full"`
	// EtaSeconds is nil when there is no cap, already full, or the
	// creation rate is zero.
	EtaSeconds *float64 `json:"etaSeconds"`
	At         int64    `json:"at"`
	// Top stat row of the summary page, so it can poll this same
	// endpoint and update in place instead of waiting for a refresh.
	ItemsTotal   int             `json:"itemsTotal"`
	SofrehsToday int             `json:"sofrehsToday"`
	ItemsToday   int             `json:"itemsToday"`
	PeopleToday  int             `json:"peopleToday"`
	TotalGuests  int             `json:"totalGuests"`
	AudioCount   int             `json:"audioCount"`
	Unread       int             `json:"unread"`
	UnreadOrders int             `json:"unreadOrders"`
	Tasks        *DashboardTasks `json:"tasks,omitempty"`
}

func etaSeconds(count, max int, perSec float64) *float64 {
	if max <= 0 || count >= max || perSec <= 0 {
		return nil
	}
	eta := float64(max-count) / perSec
	return &eta
}

// The summary page polls rates every 25s and every summary load
// embeds them. Cache stale-while-revalidate just under the poll
// interval: polls answer instantly, one background refresh per
// cycle keeps the numbers a few seconds old at most. The inbox classification and
// payment counts share this snapshot. The unique-guest distinct
// scans that used to ride it every 9s now come from their own
// longer-lived caches (cachedTotalGuests/cachedGuestsToday).
var ratesCache swrCache[AdminRates]

func adminRates() AdminRates {
	return ratesCache.get(9_000, computeAdminRates)
}

func computeAdminRates() AdminRates {
	now := nowMs()
	nowSec := now / 1000
	today := dayStart(now)
	var items1, items5, items60, sof1, sof5, sof60 int64
	var itemsTotal, sofrehsToday, itemsToday, audioCount, unread, unreadOrders int
	_ = sqldbRead.QueryRow(`
		SELECT
			(SELECT COUNT(*) FROM item WHERE created_at > ?),
			(SELECT COUNT(*) FROM item WHERE created_at > ?),
			(SELECT COUNT(*) FROM item WHERE created_at > ?),
			(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at > ?),
			(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at > ?),
			(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at > ?),
			(SELECT COUNT(*) FROM item),
			(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at >= ?),
			(SELECT COUNT(*) FROM item WHERE created_at >= ?),
			(SELECT COUNT(*) FROM item INDEXED BY item_audio WHERE audio_enc IS NOT NULL),
			(SELECT COUNT(*) FROM contact WHERE read = 0 AND archived_at IS NULL AND NOT (`+orderRelatedExpr+`)),
			(SELECT COUNT(*) FROM contact WHERE read = 0 AND archived_at IS NULL AND (`+orderRelatedExpr+`))`,
		now-60_000, now-300_000, now-3_600_000,
		now-60_000, now-300_000, now-3_600_000,
		today, today).
		Scan(&items1, &items5, &items60, &sof1, &sof5, &sof60,
			&itemsTotal, &sofrehsToday, &itemsToday, &audioCount, &unread, &unreadOrders)
	count := logicalSofrehCount()
	max := maxSofrehs()
	sofrehs := rateWindow(sof1, sof5, sof60)
	remaining := 0
	if max > count {
		remaining = max - count
	}
	return AdminRates{
		Requests: rateWindow(
			requestsInWindow(nowSec, 60),
			requestsInWindow(nowSec, 300),
			requestsInWindow(nowSec, 3600)),
		Items:      rateWindow(items1, items5, items60),
		Sofrehs:    sofrehs,
		Count:      count,
		MaxSofrehs: max,
		Remaining:  remaining,
		Full:       max > 0 && count >= max,
		EtaSeconds: etaSeconds(count, max, sofrehs.PerSec),
		At:         now,
		ItemsTotal: itemsTotal, SofrehsToday: sofrehsToday, ItemsToday: itemsToday,
		PeopleToday: cachedGuestsToday(), TotalGuests: cachedTotalGuests(), AudioCount: audioCount, Unread: unread, UnreadOrders: unreadOrders, Tasks: dashboardTasks(today),
	}
}

// GET /api/page/admin/rates: the dashboard rates section polls this
// every 25s. Admin-session gated like the other page-data endpoints.
func handlePageAdminRates(w http.ResponseWriter, r *http.Request) {
	_, role := adminIdentity(r)
	if role != "analyst" && role != "manager" && role != "owner" {
		w.WriteHeader(404)
		return
	}
	noStoreJSON(w, ratesForRole(adminRates(), role))
}

func ratesForRole(rates AdminRates, role string) AdminRates {
	if role == "analyst" {
		return AdminRates{
			Count: rates.Count, ItemsTotal: rates.ItemsTotal, At: rates.At,
			SofrehsToday: rates.SofrehsToday, ItemsToday: rates.ItemsToday,
			PeopleToday: rates.PeopleToday, TotalGuests: rates.TotalGuests, AudioCount: rates.AudioCount,
		}
	}
	return rates
}
