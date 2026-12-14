package app

// Umami first-party proxy (src/lib/umami-proxy.ts, PARITY-SPEC §12) and
// admin traffic stats (src/lib/umami.ts, PARITY-SPEC §13).
//
// The proxy replaces the old rewrites, which forwarded the visitor's
// Cookie header (owner/admin/guest sessions) to the analytics origin.
// Here only a small allowlist of headers crosses: content-type,
// user-agent, accept-language, and the client IP as x-forwarded-for
// (Umami hashes it for visitor identity). Cookies and authorization
// never do.
//
// Admin stats auth is a read-only share link for this one website
// (UMAMI_SHARE_SLUG): GET /api/share/<slug> mints a share token, stats
// calls send it as x-umami-share-token plus the x-umami-share-context
// header Umami 3.x requires. No Umami password lives in the app.
// Everything is best-effort: any failure yields null data and the
// dashboard shows «آمار در دسترس نیست» instead of breaking.

import (
	"bytes"
	"encoding/json"
	"io"
	"math"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	umamiProxyTimeout = 5 * time.Second
	umamiScriptTTLMs  = 60 * 60_000
	// 8 parallel stats calls under load each take ~1s alone; 3s made
	// the whole section vanish («آمار در دسترس نیست») at peak.
	umamiAPITimeout   = 10 * time.Second
	umamiTokenTTLMs   = 3600_000
	umamiStatsCacheMs = 60_000
	// Tehran day math reuses db.go's tehranOffsetMs/dayMs/dayStart
	// (fixed +03:30, no DST since 2022).
)

// ── First-party proxy ──────────────────────────────────────────────

// umamiForwardHeaders is the allowlist: content-type, user-agent and
// accept-language when present, plus x-forwarded-for from the trimmed
// x-real-ip when present. Nothing else — in particular never Cookie or
// Authorization.
func umamiForwardHeaders(r *http.Request) http.Header {
	headers := http.Header{}
	for _, name := range []string{"Content-Type", "User-Agent", "Accept-Language"} {
		if value := r.Header.Get(name); value != "" {
			headers.Set(name, value)
		}
	}
	if headers.Get("User-Agent") == "" {
		// Suppress Go's default User-Agent so only allowlisted
		// headers cross (an empty value is not sent).
		headers["User-Agent"] = []string{""}
	}
	if ip := strings.TrimSpace(r.Header.Get("X-Real-IP")); ip != "" {
		headers.Set("X-Forwarded-For", ip)
	}
	return headers
}

// The tracker script is static; cache it in-process (1h, failures not
// cached) so page loads do not pay a proxy round-trip every time.
var (
	umamiScriptMu          sync.Mutex
	umamiScriptCacheBody   []byte
	umamiScriptCacheType   string
	umamiScriptCacheAt     int64
	umamiScriptCacheFilled bool
)

// handleUmamiScript serves GET /stats/script.js.
func handleUmamiScript(w http.ResponseWriter, r *http.Request) {
	umamiScriptMu.Lock()
	if umamiScriptCacheFilled && nowMs()-umamiScriptCacheAt < umamiScriptTTLMs {
		body, contentType := umamiScriptCacheBody, umamiScriptCacheType
		umamiScriptMu.Unlock()
		w.Header().Set("Content-Type", contentType)
		w.Header().Set("Cache-Control", "public, max-age=3600")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(body)
		return
	}
	umamiScriptMu.Unlock()

	req, err := http.NewRequest(http.MethodGet, umamiURL+"/script.js", nil)
	if err != nil {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	req.Header = umamiForwardHeaders(r)
	client := &http.Client{Timeout: umamiProxyTimeout}
	res, err := client.Do(req)
	if err != nil {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	body, err := io.ReadAll(res.Body)
	if err != nil {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	contentType := res.Header.Get("Content-Type")
	if contentType == "" {
		contentType = "application/javascript"
	}
	umamiScriptMu.Lock()
	umamiScriptCacheBody = body
	umamiScriptCacheType = contentType
	umamiScriptCacheAt = nowMs()
	umamiScriptCacheFilled = true
	umamiScriptMu.Unlock()

	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "public, max-age=3600")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(body)
}

// handleUmamiSend serves POST /stats/api/send: the body is forwarded
// verbatim with no size cap, and the upstream status and body come
// back as-is. Network error/timeout is an empty 502.
func handleUmamiSend(w http.ResponseWriter, r *http.Request) {
	var body []byte
	var err error
	if r.Body != nil {
		body, err = io.ReadAll(r.Body)
	}
	if err != nil {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	req, err := http.NewRequest(http.MethodPost, umamiURL+"/api/send", bytes.NewReader(body))
	if err != nil {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	req.Header = umamiForwardHeaders(r)
	client := &http.Client{Timeout: umamiProxyTimeout}
	res, err := client.Do(req)
	if err != nil {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	defer res.Body.Close()
	text, err := io.ReadAll(res.Body)
	if err != nil {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	contentType := res.Header.Get("Content-Type")
	if contentType == "" {
		contentType = "application/json"
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(res.StatusCode)
	_, _ = w.Write(text)
}

// ── Admin stats ────────────────────────────────────────────────────

// Metric lists pass through verbatim (raw JSON per row), exactly like
// umami.ts returning the upstream arrays untouched.
type umamiMetricList []json.RawMessage

type umamiPoint struct {
	T         int64   `json:"t"` // bucket start, epoch ms
	Pageviews float64 `json:"pageviews"`
	Visitors  float64 `json:"visitors"`
}

type umamiPrev struct {
	Visitors   float64 `json:"visitors"`
	Pageviews  float64 `json:"pageviews"`
	Visits     float64 `json:"visits"`
	BounceRate float64 `json:"bounceRate"`
	AvgTime    float64 `json:"avgTime"`
}

type umamiStatsData struct {
	Range      string          `json:"range"`
	Visitors   float64         `json:"visitors"`
	Pageviews  float64         `json:"pageviews"`
	Visits     float64         `json:"visits"`
	Bounces    float64         `json:"bounces"`
	BounceRate float64         `json:"bounceRate"` // 0-100
	AvgTime    float64         `json:"avgTime"`    // seconds per visit
	Prev       umamiPrev       `json:"prev"`
	Series     []umamiPoint    `json:"series"`
	Pages      umamiMetricList `json:"pages"`
	Referrers  umamiMetricList `json:"referrers"`
	Devices    umamiMetricList `json:"devices"`
	Browsers   umamiMetricList `json:"browsers"`
	Countries  umamiMetricList `json:"countries"`
	Active     *float64        `json:"active"`
}

type umamiRawStats struct {
	Pageviews  float64 `json:"pageviews"`
	Visitors   float64 `json:"visitors"`
	Visits     float64 `json:"visits"`
	Bounces    float64 `json:"bounces"`
	TotalTime  float64 `json:"totaltime"`
	Comparison *struct {
		Pageviews float64 `json:"pageviews"`
		Visitors  float64 `json:"visitors"`
		Visits    float64 `json:"visits"`
		Bounces   float64 `json:"bounces"`
		TotalTime float64 `json:"totaltime"`
	} `json:"comparison"`
}

// Share-token cache (1h) with single-flight minting, like umami.ts.
type umamiTokenCall struct {
	done  chan struct{}
	token string
}

var (
	umamiTokenMu       sync.Mutex
	umamiTokenCached   string
	umamiTokenCachedAt int64
	umamiTokenInflight *umamiTokenCall
)

// umamiShareToken returns a cached token when fresh, joins an
// in-flight mint when there is one, and otherwise mints. force always
// mints fresh (the 401-remint path). "" on any failure or when no
// share slug is configured.
func umamiShareToken(force bool) string {
	if umamiShareSlug == "" {
		return ""
	}
	umamiTokenMu.Lock()
	if !force && umamiTokenCached != "" && nowMs()-umamiTokenCachedAt < umamiTokenTTLMs {
		token := umamiTokenCached
		umamiTokenMu.Unlock()
		return token
	}
	if !force && umamiTokenInflight != nil {
		call := umamiTokenInflight
		umamiTokenMu.Unlock()
		<-call.done
		return call.token
	}
	call := &umamiTokenCall{done: make(chan struct{})}
	umamiTokenInflight = call
	umamiTokenMu.Unlock()

	token := umamiMintToken()

	umamiTokenMu.Lock()
	if umamiTokenInflight == call {
		umamiTokenInflight = nil
	}
	call.token = token
	close(call.done)
	umamiTokenMu.Unlock()
	return token
}

func umamiMintToken() string {
	req, err := http.NewRequest(http.MethodGet,
		umamiURL+"/api/share/"+encodeURIComponent(umamiShareSlug), nil)
	if err != nil {
		return ""
	}
	client := &http.Client{Timeout: umamiAPITimeout}
	res, err := client.Do(req)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return ""
	}
	body, err := io.ReadAll(res.Body)
	if err != nil {
		return ""
	}
	var parsed struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil || parsed.Token == "" {
		return ""
	}
	umamiTokenMu.Lock()
	umamiTokenCached = parsed.Token
	umamiTokenCachedAt = nowMs()
	umamiTokenMu.Unlock()
	return parsed.Token
}

// umamiAPI GETs one stats endpoint with the share-token headers,
// reminting the token once on a 401. ok=false on any failure.
func umamiAPI(path string, out any) bool {
	for attempt := 0; attempt < 2; attempt++ {
		token := umamiShareToken(attempt > 0)
		if token == "" {
			return false
		}
		req, err := http.NewRequest(http.MethodGet,
			umamiURL+"/api/websites/"+umamiWebsiteID+path, nil)
		if err != nil {
			return false
		}
		req.Header.Set("X-Umami-Share-Token", token)
		req.Header.Set("X-Umami-Share-Context", "1")
		client := &http.Client{Timeout: umamiAPITimeout}
		res, err := client.Do(req)
		if err != nil {
			return false
		}
		if res.StatusCode == http.StatusUnauthorized && attempt == 0 {
			res.Body.Close()
			continue // stale token, remint once
		}
		if res.StatusCode < 200 || res.StatusCode >= 300 {
			res.Body.Close()
			return false
		}
		body, err := io.ReadAll(res.Body)
		res.Body.Close()
		if err != nil {
			return false
		}
		return json.Unmarshal(body, out) == nil
	}
	return false
}

// umamiJSRound is Math.round: halves round toward +Infinity.
func umamiJSRound(x float64) float64 { return math.Floor(x + 0.5) }

func umamiRate(bounces, visits float64) float64 {
	if visits > 0 {
		return umamiJSRound(bounces / visits * 100)
	}
	return 0
}

func umamiAvg(totalTime, visits float64) float64 {
	if visits > 0 {
		return umamiJSRound(totalTime / visits)
	}
	return 0
}

// umamiBucketEpoch parses an Umami bucket start: a Tehran wall-clock
// string ("2026-12-12 16:00:00") read as +03:30. ok=false when
// unparsable (JS Date.parse NaN: the entry then never matches a
// bucket, which skipping reproduces).
func umamiBucketEpoch(x string) (int64, bool) {
	s := strings.Replace(x, " ", "T", 1) + "+03:30"
	t, err := time.Parse("2006-01-02T15:04:05-07:00", s)
	if err != nil {
		return 0, false
	}
	return t.UnixMilli(), true
}

type umamiSeriesRaw struct {
	Pageviews []struct {
		X string  `json:"x"`
		Y float64 `json:"y"`
	} `json:"pageviews"`
	Sessions []struct {
		X string  `json:"x"`
		Y float64 `json:"y"`
	} `json:"sessions"`
}

var (
	umamiStatsMu    sync.Mutex
	umamiStatsCache = map[string]struct {
		at   int64
		data *umamiStatsData
	}{}
)

// umamiStats returns the admin stats for range ("today"|"7"|"14"|"30"),
// cached per range for 60s, or nil on any upstream/config failure.
// Only the /stats call failing makes the whole result nil; the other
// calls degrade to empty arrays / zero-filled series / active null.
func umamiStats(rangeName string) *umamiStatsData {
	umamiStatsMu.Lock()
	if hit, ok := umamiStatsCache[rangeName]; ok && nowMs()-hit.at < umamiStatsCacheMs {
		data := hit.data
		umamiStatsMu.Unlock()
		return data
	}
	umamiStatsMu.Unlock()
	if umamiShareSlug == "" {
		return nil
	}

	now := nowMs()
	// Tehran midnight (epoch ms) for the day containing now.
	midnight := dayStart(now)
	days := int64(1)
	unit := "hour"
	if rangeName != "today" {
		unit = "day"
		switch rangeName {
		case "7":
			days = 7
		case "14":
			days = 14
		case "30":
			days = 30
		}
	}
	start := midnight - (days-1)*dayMs
	q := "startAt=" + strconv.FormatInt(start, 10) + "&endAt=" + strconv.FormatInt(now, 10)

	var (
		stats     umamiRawStats
		series    umamiSeriesRaw
		pages     umamiMetricList
		referrers umamiMetricList
		devices   umamiMetricList
		browsers  umamiMetricList
		countries umamiMetricList
		active    struct {
			Visitors *float64 `json:"visitors"`
		}
		statsOK, seriesOK, pagesOK, referrersOK bool
		devicesOK, browsersOK, countriesOK      bool
		activeOK                                bool
	)
	var wg sync.WaitGroup
	call := func(path string, out any, ok *bool) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			*ok = umamiAPI(path, out)
		}()
	}
	call("/stats?"+q, &stats, &statsOK)
	call("/pageviews?"+q+"&unit="+unit+"&timezone=Asia%2FTehran", &series, &seriesOK)
	call("/metrics?"+q+"&type=path&limit=5", &pages, &pagesOK)
	call("/metrics?"+q+"&type=referrer&limit=5", &referrers, &referrersOK)
	call("/metrics?"+q+"&type=device&limit=5", &devices, &devicesOK)
	call("/metrics?"+q+"&type=browser&limit=5", &browsers, &browsersOK)
	call("/metrics?"+q+"&type=country&limit=5", &countries, &countriesOK)
	call("/active", &active, &activeOK)
	wg.Wait()

	if !statsOK {
		// Serve the last good stats instead of an empty section; one
		// slow upstream minute must not blank the page.
		umamiStatsMu.Lock()
		defer umamiStatsMu.Unlock()
		if hit, ok := umamiStatsCache[rangeName]; ok {
			return hit.data
		}
		return nil
	}

	// Fill empty buckets so the chart spans the whole range.
	step := int64(dayMs)
	buckets := days
	if unit == "hour" {
		step = 3600_000
		buckets = (now-start)/step + 1
	}
	pv := map[int64]float64{}
	vs := map[int64]float64{}
	if seriesOK {
		for _, p := range series.Pageviews {
			if t, ok := umamiBucketEpoch(p.X); ok {
				pv[t] = p.Y
			}
		}
		for _, p := range series.Sessions {
			if t, ok := umamiBucketEpoch(p.X); ok {
				vs[t] = p.Y
			}
		}
	}
	points := make([]umamiPoint, 0, buckets)
	for i := int64(0); i < buckets; i++ {
		t := start + i*step
		points = append(points, umamiPoint{T: t, Pageviews: pv[t], Visitors: vs[t]})
	}

	var prevRaw struct{ Pageviews, Visitors, Visits, Bounces, TotalTime float64 }
	if stats.Comparison != nil {
		prevRaw.Pageviews = stats.Comparison.Pageviews
		prevRaw.Visitors = stats.Comparison.Visitors
		prevRaw.Visits = stats.Comparison.Visits
		prevRaw.Bounces = stats.Comparison.Bounces
		prevRaw.TotalTime = stats.Comparison.TotalTime
	}
	emptyIfNil := func(list umamiMetricList, ok bool) umamiMetricList {
		if !ok || list == nil {
			return umamiMetricList{}
		}
		return list
	}
	data := &umamiStatsData{
		Range:      rangeName,
		Visitors:   stats.Visitors,
		Pageviews:  stats.Pageviews,
		Visits:     stats.Visits,
		Bounces:    stats.Bounces,
		BounceRate: umamiRate(stats.Bounces, stats.Visits),
		AvgTime:    umamiAvg(stats.TotalTime, stats.Visits),
		Prev: umamiPrev{
			Visitors:   prevRaw.Visitors,
			Pageviews:  prevRaw.Pageviews,
			Visits:     prevRaw.Visits,
			BounceRate: umamiRate(prevRaw.Bounces, prevRaw.Visits),
			AvgTime:    umamiAvg(prevRaw.TotalTime, prevRaw.Visits),
		},
		Series:    points,
		Pages:     emptyIfNil(pages, pagesOK),
		Referrers: emptyIfNil(referrers, referrersOK),
		Devices:   emptyIfNil(devices, devicesOK),
		Browsers:  emptyIfNil(browsers, browsersOK),
		Countries: emptyIfNil(countries, countriesOK),
	}
	if activeOK {
		data.Active = active.Visitors
	}

	umamiStatsMu.Lock()
	umamiStatsCache[rangeName] = struct {
		at   int64
		data *umamiStatsData
	}{at: nowMs(), data: data}
	umamiStatsMu.Unlock()
	return data
}

// handleAdminUmami serves GET /api/admin/umami?range= — auth first
// (unauthenticated is an empty 404, like every admin route), an
// unrecognized range silently means today, and upstream failure is
// {"data":null}, never an error.
func handleAdminUmami(w http.ResponseWriter, r *http.Request) {
	if !hasAdminSession(readCookie(r, adminCookie)) {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	rangeName := r.URL.Query().Get("range")
	switch rangeName {
	case "today", "7", "14", "30":
	default:
		rangeName = "today"
	}
	data := umamiStats(rangeName)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, struct {
		Data *umamiStatsData `json:"data"`
	}{Data: data})
}
