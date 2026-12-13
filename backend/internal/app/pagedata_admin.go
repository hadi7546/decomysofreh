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
	Sofrehs  int `json:"sofrehs"`
	Items    int `json:"items"`
	Unread   int `json:"unread"`
	Contacts int `json:"contacts"`
}

// adminCounts: light counts for the admin layout (nav badges + footer
// totals) and the pages that only need one number.
func adminCounts() AdminCounts {
	var c AdminCounts
	_ = sqldbRead.QueryRow(`
		SELECT
			((SELECT COUNT(DISTINCT group_id) FROM sofreh WHERE group_id IS NOT NULL) + (SELECT COUNT(*) FROM sofreh WHERE group_id IS NULL)),
			(SELECT COUNT(*) FROM item),
			(SELECT COUNT(*) FROM contact WHERE read = 0),
			(SELECT COUNT(*) FROM contact)`).Scan(&c.Sofrehs, &c.Items, &c.Unread, &c.Contacts)
	return c
}

type AdminExtraStats struct {
	EmptySofrehs     int `json:"emptySofrehs"`
	LegacySofrehs    int `json:"legacySofrehs"`
	E2ESofrehs       int `json:"e2eSofrehs"`
	GuestsToday      int `json:"guestsToday"`
	SofrehsYesterday int `json:"sofrehsYesterday"`
	ItemsYesterday   int `json:"itemsYesterday"`
	SofrehsWithFiles int `json:"sofrehsWithFiles"`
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
			(SELECT COUNT(*) FROM sofreh s WHERE s.page = 0 AND COALESCE(s.group_id, s.id) NOT IN (
				SELECT COALESCE(x.group_id, x.id) FROM item i JOIN sofreh x ON x.id = i.sofreh_id
			)),
			(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND pub_key IS NULL),
			(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND pub_key IS NOT NULL),
			(SELECT COUNT(DISTINCT guest_hash) FROM item WHERE created_at >= ? AND guest_hash IS NOT NULL),
			(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at >= ? AND created_at < ?),
			(SELECT COUNT(*) FROM item WHERE created_at >= ? AND created_at < ?),
			(SELECT COUNT(DISTINCT COALESCE(s.group_id, s.id)) FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE i.file_stored IS NOT NULL)`,
		today, yesterday, today, yesterday, today).Scan(
		&s.EmptySofrehs, &s.LegacySofrehs, &s.E2ESofrehs, &s.GuestsToday,
		&s.SofrehsYesterday, &s.ItemsYesterday, &s.SofrehsWithFiles)
	return s
}

func totalGuests() int {
	var n int
	_ = sqldbRead.QueryRow("SELECT COUNT(DISTINCT guest_hash) FROM item WHERE guest_hash IS NOT NULL").Scan(&n)
	return n
}

// catalog.ts ITEMS / CARPETS labels, verbatim.
var itemLabels = map[string]string{
	"watermelon":  "قاچ هندونه",
	"pomegranate": "انار",
	"ajil":        "آجیل",
	"persimmon":   "خرمالو",
	"candle":      "شمع و شمعدون",
	"tea":         "چای و سماور",
	"divan":       "دیوان حافظ",
	"shirini":     "شیرینی",
	"basloogh":    "باسلوق",
	"masghati":    "مسقطی",
	"pumpkin":     "کدو حلوایی پخته",
	"termeh":      "پارچه ترمه",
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
		c.Label = itemLabels[c.Kind]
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
	now := sampleCPU()
	prev := metricsLast
	if prev == nil || now.t-prev.t < 100 {
		time.Sleep(250 * time.Millisecond)
		prev = &now
	}
	cur := sampleCPU()
	metricsLast = &cur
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
	signedIn := isPath && adminSignedIn(r)
	var counts map[string]int
	if signedIn {
		c := adminCounts()
		counts = map[string]int{"unread": c.Unread, "sofrehs": c.Sofrehs, "items": c.Items}
	}
	noStoreJSON(w, map[string]any{
		"isAdminPath": isPath,
		"signedIn":    signedIn,
		"counts":      counts,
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
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	noStoreJSON(w, summaryProps(r.Header.Get("X-Admin-Slug")))
}

func summaryProps(slug string) map[string]any {
	return map[string]any{
		"slug":        slug,
		"stats":       adminStats(),
		"extra":       adminExtraStats(),
		"totalGuests": totalGuests(),
		"storage":     storageStats(),
		"itemTypes":   itemTypeDistribution(),
		"designs":     designDistribution(),
		"top":         orEmpty(topSofrehs(5)),
		"topGuests":   topGuests(5),
		"referrals":   referralStats(5),
		"series":      adminActivity(30),
		"recent":      orEmpty(recentItems(8)),
		"server":      serverMetrics(),
	}
}

func orEmpty[T any](rows []T) []T {
	if rows == nil {
		return []T{}
	}
	return rows
}

// GET /api/page/admin/sofrehs — SofrehsPage props:
// recentSofrehs() (default 30) + adminCounts().sofrehs.
func handlePageAdminSofrehs(w http.ResponseWriter, r *http.Request) {
	adminPageData(w, r, func() map[string]any {
		return map[string]any{
			"recent":       orEmpty(recentSofrehs(30)),
			"totalSofrehs": adminCounts().Sofrehs,
		}
	})
}

// GET /api/page/admin/activity — ActivityPage props:
// hourlyActivity("today"), adminActivity() (default 14),
// recentItems() (default 20), adminCounts().items.
func handlePageAdminActivity(w http.ResponseWriter, r *http.Request) {
	adminPageData(w, r, func() map[string]any {
		return map[string]any{
			"hourly":     hourlyActivity("today"),
			"series":     adminActivity(14),
			"items":      orEmpty(recentItems(20)),
			"totalItems": adminCounts().Items,
		}
	})
}

// GET /api/page/admin/contacts — ContactsPage props:
// listContacts(20), adminCounts().contacts / .unread.
func handlePageAdminContacts(w http.ResponseWriter, r *http.Request) {
	adminPageData(w, r, func() map[string]any {
		counts := adminCounts()
		return map[string]any{
			"contacts":      orEmpty(listContacts(20)),
			"totalContacts": counts.Contacts,
			"unread":        counts.Unread,
		}
	})
}

// GET /api/page/admin/settings — SettingsPage props.
func handlePageAdminSettings(w http.ResponseWriter, r *http.Request) {
	adminPageData(w, r, func() map[string]any {
		return map[string]any{
			"fileUploadEnabled":  fileUploadEnabled(),
			"audioEnabled":       audioEnabled(),
			"carpetThemeEnabled": carpetThemeEnabled(),
			"maxSofrehs":         maxSofrehs(),
			"sofrehCount":        logicalSofrehCount(),
			"blockedReferrers":   strings.Join(blockedReferrers(), "\n"),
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
