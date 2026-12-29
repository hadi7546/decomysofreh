package app

// Admin page-data endpoints for the Next frontend: the exact props the
// Node panel pages computed server-side, exposed as JSON so Next can
// become frontend-only.
//
//	GET /api/page/admin/session   ~ [slug]/layout.tsx gate + counts
//	GET /api/page/admin/summary   ~ [slug]/(panel)/page.tsx
//	GET /api/page/admin/sofrehs   ~ [slug]/(panel)/sofrehs/page.tsx
//	GET /api/page/admin/activity  ~ [slug]/(panel)/activity/page.tsx
//	GET /api/page/admin/contacts  ~ [slug]/(panel)/contacts/page.tsx
//	GET /api/page/admin/settings  ~ [slug]/(panel)/settings/page.tsx
//	GET /api/page/admin/gallery   ~ [slug]/(panel)/gallery/page.tsx
//
// The slug travels in the X-Admin-Slug header (Next forwards it from
// the [slug] route param); the admin cookie is forwarded as-is. The
// session endpoint always answers 200 so the frontend can tell a
// wrong slug (isAdminPath=false -> its 404 page) from a signed-out
// admin (login form). The data endpoints follow the existing admin
// API convention: unauthenticated = empty 404, never 401, so the
// panel's existence stays hidden. Like the other /api/admin/* GETs
// they check the session cookie only, not the slug (the slug gate is
// the session endpoint's job, exactly as login checks it once).
// Everything here is personal/operational: Cache-Control: no-store.

import (
	"log"
	"net/http"
	"os"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ── DB helpers the panel pages used (db.ts) ────────────────────────

type AdminCounts struct {
	Sofrehs      int `json:"sofrehs"`
	Items        int `json:"items"`
	Unread       int `json:"unread"`
	UnreadOrders int `json:"unreadOrders"`
	Contacts     int `json:"contacts"`
}

// adminCounts: light counts for the admin layout (nav badges + footer
// totals) and the pages that only need one number.
func adminCounts() AdminCounts {
	var c AdminCounts
	_ = sqldbRead.QueryRow(`
		SELECT
			(SELECT COUNT(*) FROM sofreh WHERE page = 0),
			(SELECT COUNT(*) FROM item),
			(SELECT COUNT(*) FROM contact WHERE read = 0 AND archived_at IS NULL AND NOT (`+orderRelatedExpr+`)),
			(SELECT COUNT(*) FROM contact WHERE read = 0 AND archived_at IS NULL AND (`+orderRelatedExpr+`)),
			(SELECT COUNT(*) FROM contact WHERE archived_at IS NULL)`).Scan(&c.Sofrehs, &c.Items, &c.Unread, &c.UnreadOrders, &c.Contacts)
	return c
}

type AdminExtraStats struct {
	EmptySofrehs      int `json:"emptySofrehs"`
	LegacySofrehs     int `json:"legacySofrehs"`
	E2ESofrehs        int `json:"e2eSofrehs"`
	GuestsToday       int `json:"guestsToday"`
	SofrehsYesterday  int `json:"sofrehsYesterday"`
	ItemsYesterday    int `json:"itemsYesterday"`
	SofrehsWithFiles  int `json:"sofrehsWithFiles"`
	UsersTotal        int `json:"usersTotal"`
	UsersWithUsername int `json:"usersWithUsername"`
}

// adminExtraStats: page-0 rows stand for one logical sofreh each, so
// counts over them count logical sofrehs even when some group_id
// values are still NULL.
func adminExtraStats() AdminExtraStats {
	today := dayStart(nowMs())
	yesterday := today - dayMs
	var s AdminExtraStats
	_ = sqldbRead.QueryRow(`
		SELECT
			(SELECT COUNT(*) FROM sofreh s
				LEFT JOIN (SELECT DISTINCT COALESCE(x.group_id, x.id) AS k
					FROM item i JOIN sofreh x ON x.id = i.sofreh_id) g
					ON g.k = COALESCE(s.group_id, s.id)
				WHERE s.page = 0 AND g.k IS NULL),
			(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND pub_key IS NULL),
			(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND pub_key IS NOT NULL),
			(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at >= ? AND created_at < ?),
			(SELECT COUNT(*) FROM item WHERE created_at >= ? AND created_at < ?),
			(SELECT COUNT(DISTINCT COALESCE(s.group_id, s.id)) FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE i.file_stored IS NOT NULL),
			(SELECT COUNT(DISTINCT creator_hash) FROM sofreh WHERE page = 0 AND deleted_at IS NULL AND creator_hash IS NOT NULL),
			(SELECT COUNT(DISTINCT creator_hash) FROM sofreh WHERE page = 0 AND deleted_at IS NULL AND creator_hash IS NOT NULL AND username IS NOT NULL AND username != '')`,
		yesterday, today, yesterday, today).Scan(
		&s.EmptySofrehs, &s.LegacySofrehs, &s.E2ESofrehs,
		&s.SofrehsYesterday, &s.ItemsYesterday, &s.SofrehsWithFiles,
		&s.UsersTotal, &s.UsersWithUsername)
	return s
}

// Unique-guest counts are full distinct scans over item (the single
// priciest admin query cold: tens of seconds when the page cache is
// thrashing). They change slowly, so they live in their own
// stale-while-revalidate caches shared by the summary aggregates,
// the headline stats and the 10s rates poll, instead of riding
// every one of those queries.
var totalGuestsCache swrCache[int]

func totalGuestsQuery() int {
	var n int
	_ = sqldbRead.QueryRow("SELECT COUNT(DISTINCT guest_hash) FROM item WHERE guest_hash IS NOT NULL").Scan(&n)
	return n
}

func cachedTotalGuests() int {
	return totalGuestsCache.peekOrPrime(300_000, totalGuestsQuery)
}

var guestsTodayCache swrCache[int]

func guestsTodayQuery() int {
	var n int
	_ = sqldbRead.QueryRow(
		"SELECT COUNT(DISTINCT guest_hash) FROM item WHERE created_at >= ? AND guest_hash IS NOT NULL",
		dayStart(nowMs())).Scan(&n)
	return n
}

func cachedGuestsToday() int {
	return guestsTodayCache.peekOrPrime(60_000, guestsTodayQuery)
}

// catalog.ts ITEMS / CARPETS labels, verbatim.
var itemLabels = map[string]string{
	"watermelon":  "قاچ هندونه",
	"pomegranate": "انار",
	"ajil":        "آجیل",
	"tangerine":   "ظرف آجیل",
	"persimmon":   "خرمالو",
	"beetroot":    "لبو داغ",
	"candle":      "شمع و شمعدون",
	"tea":         "چای و سماور",
	"teaglass":    "چای کمرباریک",
	"divan":       "دیوان حافظ (فال)",
	"shirini":     "شیرینی",
	"basloogh":    "باسلوق",
	"masghati":    "مسقطی",
	"pumpkin":     "کدو حلوایی پخته",
	"termeh":      "پارچه ترمه",
	"chocolate":   "قندون شکلات",
	"pinecone":    "انار طلایی",
	"flowerpot":   "گل و گلدون",
}

var carpetLabels = map[string]string{
	"toranj":  "ترنج‌دار",
	"kashan":  "کاشان",
	"qashqai": "قشقایی",
	"termeh":  "ترمه",
	"gelim":   "گلیم",
	"lori":    "لری",
	"balochi": "بلوچی",
	"golvani": "گلونی",
}

type ItemKindCount struct {
	Kind  string `json:"kind"`
	Label string `json:"label"`
	N     int    `json:"n"`
}

func itemTypeDistribution() []ItemKindCount {
	out := []ItemKindCount{}
	rows, err := sqldbRead.Query("SELECT kind, COUNT(*) AS n FROM item GROUP BY kind ORDER BY n DESC")
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var c ItemKindCount
		if err := rows.Scan(&c.Kind, &c.N); err != nil {
			continue
		}
		if e, ok := itemConfigOf(c.Kind); ok {
			c.Label = e.Name
		} else {
			c.Label = itemLabels[c.Kind]
		}
		if c.Label == "" {
			c.Label = c.Kind
		}
		out = append(out, c)
	}
	return out
}

type DesignCount struct {
	Design string `json:"design"`
	Label  string `json:"label"`
	N      int    `json:"n"`
}

func designDistribution() []DesignCount {
	out := []DesignCount{}
	rows, err := sqldbRead.Query("SELECT design, COUNT(*) AS n FROM sofreh WHERE page = 0 GROUP BY design ORDER BY n DESC")
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var c DesignCount
		if err := rows.Scan(&c.Design, &c.N); err != nil {
			continue
		}
		c.Label = carpetLabels[c.Design]
		if c.Label == "" {
			c.Label = c.Design
		}
		out = append(out, c)
	}
	return out
}

type TopGuest struct {
	Guest string `json:"guest"`
	N     int    `json:"n"`
	Last  int64  `json:"last"`
}

// topGuests: busiest guests by placed items (guest names are
// plaintext, fine for admin).
func topGuests(limit int) []TopGuest {
	out := []TopGuest{}
	rows, err := sqldbRead.Query(`
		SELECT MAX(guest) AS guest, COUNT(*) AS n, MAX(created_at) AS last
		FROM item WHERE guest_hash IS NOT NULL GROUP BY guest_hash
		ORDER BY n DESC, last DESC LIMIT ?`, limit)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var g TopGuest
		if err := rows.Scan(&g.Guest, &g.N, &g.Last); err == nil {
			out = append(out, g)
		}
	}
	return out
}

// ── Server metrics (src/lib/server-metrics.ts) ─────────────────────

// Inside the container /proc/loadavg, /proc/stat and /proc/meminfo
// still describe the host; the cgroup files describe this container
// (CPU cap 1.75 cores in production). DEVIATION: rss/heapUsed/
// heapTotal are this Go process's numbers (VmRSS + runtime heap),
// where Node reported its own — same fields, same meaning.
type ServerMetrics struct {
	Load            [3]float64 `json:"load"`
	Cores           int        `json:"cores"`
	CPUCap          *float64   `json:"cpuCap"`
	HostCPUPct      float64    `json:"hostCpuPct"`
	ContainerCPUPct *float64   `json:"containerCpuPct"`
	MemTotal        int64      `json:"memTotal"`
	MemUsed         int64      `json:"memUsed"`
	MemAvailable    int64      `json:"memAvailable"`
	RSS             int64      `json:"rss"`
	HeapUsed        int64      `json:"heapUsed"`
	HeapTotal       int64      `json:"heapTotal"`
}

type cpuSample struct {
	t         int64 // ms
	hostIdle  int64
	hostTotal int64
	cgUsec    *int64
}

func readProc(path string) string {
	b, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return string(b)
}

var cgUsageRe = regexp.MustCompile(`(?m)^usage_usec (\d+)$`)

func sampleCPU() cpuSample {
	s := cpuSample{t: nowMs()}
	if stat := readProc("/proc/stat"); stat != "" {
		fields := strings.Fields(strings.SplitN(stat, "\n", 2)[0])
		for i, f := range fields[1:] {
			n, _ := strconv.ParseInt(f, 10, 64)
			s.hostTotal += n
			if i == 3 || i == 4 { // idle + iowait
				s.hostIdle += n
			}
		}
	}
	if m := cgUsageRe.FindStringSubmatch(readProc("/sys/fs/cgroup/cpu.stat")); m != nil {
		if n, err := strconv.ParseInt(m[1], 10, 64); err == nil {
			s.cgUsec = &n
		}
	}
	return s
}

var (
	metricsMu   sync.Mutex
	metricsLast *cpuSample
)

func serverMetrics() ServerMetrics {
	metricsMu.Lock()
	defer metricsMu.Unlock()
	// Never sleep for a CPU sample: the first call reports 0% and every
	// later call diffs against the previous dashboard load. The old
	// 250ms sleep sat on the summary request path (under the mutex).
	cur := sampleCPU()
	prev := metricsLast
	metricsLast = &cur
	if prev == nil || cur.t-prev.t < 100 {
		prev = &cur
	}
	dtMs := cur.t - prev.t
	if dtMs < 1 {
		dtMs = 1
	}

	var hostPct float64
	if dTotal := cur.hostTotal - prev.hostTotal; dTotal > 0 {
		hostPct = (1 - float64(cur.hostIdle-prev.hostIdle)/float64(dTotal)) * 100
		if hostPct < 0 {
			hostPct = 0
		}
		if hostPct > 100 {
			hostPct = 100
		}
	}
	// Docker-style: 100% = one full core, so the 1.75 cap reads as 175%.
	var containerPct *float64
	if cur.cgUsec != nil && prev.cgUsec != nil {
		p := float64(*cur.cgUsec-*prev.cgUsec) / float64(dtMs*1000) * 100
		if p < 0 {
			p = 0
		}
		containerPct = &p
	}

	var load [3]float64
	for i, f := range strings.Fields(readProc("/proc/loadavg")) {
		if i > 2 {
			break
		}
		load[i], _ = strconv.ParseFloat(f, 64)
	}

	var cpuCap *float64
	if parts := strings.Fields(readProc("/sys/fs/cgroup/cpu.max")); len(parts) == 2 && parts[0] != "max" {
		quota, err1 := strconv.ParseFloat(parts[0], 64)
		period, err2 := strconv.ParseFloat(parts[1], 64)
		if err1 == nil && err2 == nil && period > 0 {
			c := quota / period
			cpuCap = &c
		}
	}

	meminfo := readProc("/proc/meminfo")
	kb := func(key string) int64 {
		m := regexp.MustCompile(`(?m)^` + key + `:\s+(\d+) kB`).FindStringSubmatch(meminfo)
		if m == nil {
			return 0
		}
		n, _ := strconv.ParseInt(m[1], 10, 64)
		return n * 1024
	}
	memTotal := kb("MemTotal")
	memAvailable := kb("MemAvailable")
	memUsed := memTotal - memAvailable
	if memUsed < 0 {
		memUsed = 0
	}

	var rss int64
	if m := regexp.MustCompile(`(?m)^VmRSS:\s+(\d+) kB`).FindStringSubmatch(readProc("/proc/self/status")); m != nil {
		n, _ := strconv.ParseInt(m[1], 10, 64)
		rss = n * 1024
	}
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)

	return ServerMetrics{
		Load:            load,
		Cores:           runtime.NumCPU(),
		CPUCap:          cpuCap,
		HostCPUPct:      hostPct,
		ContainerCPUPct: containerPct,
		MemTotal:        memTotal,
		MemUsed:         memUsed,
		MemAvailable:    memAvailable,
		RSS:             rss,
		HeapUsed:        int64(ms.HeapAlloc),
		HeapTotal:       int64(ms.HeapSys),
	}
}

// ── Handlers ───────────────────────────────────────────────────────

// GET /api/page/admin/session — the layout gate: wrong slug is
// isAdminPath=false (the frontend renders its 404), a correct slug
// without a session is signedIn=false (login form), and counts ride
// along only for a signed-in admin (nav badges + footer totals).
// Counts are never exposed on a wrong slug, even with a valid cookie.
func handlePageAdminSession(w http.ResponseWriter, r *http.Request) {
	isPath := isAdminPath(r.Header.Get("X-Admin-Slug"))
	var username, role string
	if isPath {
		username, role = adminIdentity(r)
	}
	signedIn := role != ""
	var counts map[string]int
	if signedIn {
		c := adminCounts()
		if role == "analyst" {
			c.Unread, c.UnreadOrders = 0, 0
		}
		counts = map[string]int{"unread": c.Unread, "unreadOrders": c.UnreadOrders, "sofrehs": c.Sofrehs, "items": c.Items}
	}
	noStoreJSON(w, map[string]any{
		"isAdminPath": isPath,
		"signedIn":    signedIn,
		"role":        role, "username": username,
		"counts": counts,
	})
}

// adminPageData is the shared gate for the panel data endpoints:
// empty 404 when unauthenticated (existing admin convention).
func adminPageData(w http.ResponseWriter, r *http.Request, props func() map[string]any) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	noStoreJSON(w, props())
}

// GET /api/page/admin/summary — SummaryPage props, verbatim from
// (panel)/page.tsx (slug from the X-Admin-Slug header Next forwards;
// the other defaults are the db.ts default arguments the page used:
// topSofrehs/topGuests/referralStats 5, adminActivity 30,
// recentItems 8).
func handlePageAdminSummary(w http.ResponseWriter, r *http.Request) {
	_, role := adminIdentity(r)
	if role == "analyst" {
		noStoreJSON(w, analystSummary())
		return
	}
	if role != "owner" && role != "manager" {
		w.WriteHeader(404)
		return
	}
	noStoreJSON(w, summaryProps(r.Header.Get("X-Admin-Slug")))
}

// The analytical summary aggregates are the expensive part of the
// dashboard: a dozen scans over item/sofreh. They are precomputed
// in the background into the dashboard_stats snapshot table (see
// dashboard_stats.go) and this path only reads that ready payload,
// so login and panel loads never wait on the scans and a deploy no
// longer makes the first login cold. The headline stats and recent
// items are cheap indexed reads and stay fresh on every fetch (the
// live numbers also ride the rates poll); server metrics and
// storage stay outside too (storage has its own 5min SWR).
func cachedSummary() (map[string]any, int64) {
	return dashboardSnapshot()
}

// summaryAggregates runs only in the background snapshot refresh.
// Each query is timed and logged so the expensive ones are visible
// in the backend log before any phase-2 optimization.
func summaryAggregates() map[string]any {
	agg := map[string]any{}
	step := func(name string, fetch func() any) {
		start := time.Now()
		agg[name] = fetch()
		log.Printf("dashboard stats query %s took %s", name, time.Since(start).Round(time.Millisecond))
	}
	step("extra", func() any {
		extra := adminExtraStats()
		extra.GuestsToday = guestsTodayQuery()
		guestsTodayCache.prime(extra.GuestsToday)
		return extra
	})
	step("totalGuests", func() any {
		n := totalGuestsQuery()
		totalGuestsCache.prime(n)
		return n
	})
	step("itemTypes", func() any { return itemTypeDistribution() })
	step("designs", func() any { return designDistribution() })
	step("top", func() any { return orEmpty(topSofrehs(5)) })
	step("topGuests", func() any { return topGuests(5) })
	step("referrals", func() any { return referralStats(5) })
	step("series", func() any { return adminActivity(30) })
	return agg
}

func summaryProps(slug string) map[string]any {
	props := map[string]any{"slug": slug}
	agg, computedAt := cachedSummary()
	for k, v := range agg {
		props[k] = v
	}
	props["computedAt"] = computedAt
	var stats AdminStats
	var recent []AdminItem
	var wg sync.WaitGroup
	wg.Add(2)
	go func() { defer wg.Done(); stats = adminStats() }()
	go func() { defer wg.Done(); recent = recentItems(8) }()
	wg.Wait()
	props["stats"] = stats
	props["recent"] = orEmpty(recent)
	props["storage"] = storageStats()
	props["server"] = serverMetrics()
	props["rates"] = adminRates()
	return props
}

func orEmpty[T any](rows []T) []T {
	if rows == nil {
		return []T{}
	}
	return rows
}

// GET /api/page/admin/sofrehs — SofrehsPage props:
// recentSofrehs() (default 30) + adminCounts().sofrehs. The chain
// aggregate behind recentSofrehs is the priciest admin query, so the
// props use a 2min stale-while-revalidate cache populated on first access.
var sofrehsCache swrCache[map[string]any]

func sofrehsProps() map[string]any {
	return sofrehsCache.get(120_000, func() map[string]any {
		return map[string]any{
			"recent":       orEmpty(recentSofrehs(30)),
			"totalSofrehs": liveSofrehCount(),
		}
	})
}

// liveSofrehCount: logical sofrehs that are not owner-deleted; the
// sofrehs list hides deleted ones by default, so its total matches.
func liveSofrehCount() int {
	var n int
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM sofreh WHERE page = 0 AND deleted_at IS NULL").Scan(&n)
	return n
}

func handlePageAdminSofrehs(w http.ResponseWriter, r *http.Request) {
	adminPageData(w, r, sofrehsProps)
}

// GET /api/page/admin/activity — ActivityPage props:
// hourlyActivity("today"), adminActivity() (default 14),
// recentItems() (default 20), adminCounts().items.
var activityCache swrCache[map[string]any]

func activityProps() map[string]any {
	return activityCache.get(30_000, func() map[string]any {
		var hourly HourlyData
		var series []AdminDay
		var items []AdminItem
		var counts AdminCounts
		var wg sync.WaitGroup
		run := func(f func()) {
			wg.Add(1)
			go func() { defer wg.Done(); f() }()
		}
		run(func() { hourly = hourlyActivity("today") })
		run(func() { series = adminActivity(14) })
		run(func() { items = recentItems(20) })
		run(func() { _ = sqldbRead.QueryRow("SELECT COUNT(*) FROM item").Scan(&counts.Items) })
		wg.Wait()
		return map[string]any{
			"hourly":     hourly,
			"series":     series,
			"items":      orEmpty(items),
			"totalItems": counts.Items,
		}
	})
}

func handlePageAdminActivity(w http.ResponseWriter, r *http.Request) {
	adminPageData(w, r, activityProps)
}

// GET /api/page/admin/contacts — general messages only (no orders).
// GET /api/page/admin/orders — product-order tickets only, with chats.
func handlePageAdminContacts(w http.ResponseWriter, r *http.Request) { inboxProps(w, r, false) }
func handlePageAdminOrders(w http.ResponseWriter, r *http.Request)   { inboxProps(w, r, true) }

func inboxProps(w http.ResponseWriter, r *http.Request, orders bool) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	contacts, err := inboxPage(r.Context(), "", false, orders, 20, 0)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	cond := "NOT (" + orderRelatedExpr + ")"
	if orders {
		cond = "(" + orderRelatedExpr + ")"
	}
	var total, unread int
	if err := sqldbRead.QueryRowContext(r.Context(), "SELECT COUNT(*),COUNT(*) FILTER (WHERE read=0) FROM contact WHERE archived_at IS NULL AND "+cond).Scan(&total, &unread); err != nil {
		w.WriteHeader(500)
		return
	}
	noStoreJSON(w, map[string]any{"contacts": contacts, "totalContacts": total, "unread": unread})
}

// GET /api/page/admin/settings — SettingsPage props.
func handlePageAdminSettings(w http.ResponseWriter, r *http.Request) {
	adminPageData(w, r, func() map[string]any {
		return map[string]any{
			"fileUploadEnabled":  fileUploadEnabled(),
			"audioEnabled":       audioEnabled(),
			"videoEnabled":       videoEnabled(),
			"carpetThemeEnabled": carpetThemeEnabled(),
			"paidItemsEnabled":   paidItemsEnabled(),
			"maxSofrehs":         maxSofrehs(),
			"sofrehCount":        logicalSofrehCount(),
			"capacity":           capacityStats(),
			"blockedReferrers":   blockedReferrerEntries(),
		}
	})
}

// GET /api/page/admin/gallery?limit=&offset= : uploaded sofreh photos,
// newest first. Page 0 rows stand for one logical sofreh each, so
// continuation pages never duplicate a photo. The photo itself is
// served by the public GET /api/sofreh/{id}/image; this list (owner
// names included) stays behind the admin session like the rest.
func handlePageAdminGallery(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	limit := 60
	if v, present := queryParam(r, "limit"); present {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			limit = n
		}
	}
	if limit > 200 {
		limit = 200
	}
	offset := 0
	if v, present := queryParam(r, "offset"); present {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			offset = n
		}
	}
	var total int
	_ = sqldbRead.QueryRow(`SELECT COUNT(*) FROM sofreh WHERE image IS NOT NULL AND page = 0`).Scan(&total)
	type galleryItem struct {
		ID        string `json:"id"`
		Name      string `json:"name"`
		CreatedAt int64  `json:"createdAt"`
	}
	items := []galleryItem{}
	rows, err := sqldbRead.Query(`
		SELECT id, name, created_at FROM sofreh
		WHERE image IS NOT NULL AND page = 0
		ORDER BY created_at DESC, rowid DESC
		LIMIT ? OFFSET ?`, limit, offset)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var it galleryItem
			if err := rows.Scan(&it.ID, &it.Name, &it.CreatedAt); err == nil {
				items = append(items, it)
			}
		}
	}
	noStoreJSON(w, map[string]any{"total": total, "items": items})
}

// Build the analyst response from an allowlist, without fetching recent
// letters, reading personal rankings or sampling the host.
func analystSummary() map[string]any {
	agg, at := cachedSummary()
	return analystSummaryProps(agg, at, adminStats(), adminRates())
}

func analystSummaryProps(agg map[string]any, at int64, stats AdminStats, rates AdminRates) map[string]any {
	stats.Contacts, stats.Unread, stats.MaxSofrehs = 0, 0, 0
	return map[string]any{
		"stats": stats, "extra": agg["extra"], "itemTypes": agg["itemTypes"],
		"series": agg["series"], "designs": agg["designs"], "totalGuests": agg["totalGuests"],
		"computedAt": at, "rates": ratesForRole(rates, "analyst"),
	}
}
