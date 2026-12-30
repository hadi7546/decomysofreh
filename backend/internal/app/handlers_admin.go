package app

// Admin API handlers (PARITY-SPEC §13). Auth for every route here is a
// valid __Host-sofreh_admin session, checked first; unauthenticated
// callers get an empty 404 so the admin path stays hidden (never 401).
// Success responses carry Cache-Control: no-store; bad() errors do not.
// handleAdminUmami lives elsewhere (umami agent).

import (
	"encoding/json"
	"log"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
)

// ── JS-semantics helpers ────────────────────────────────────────────

// cappedJSONBody reads a JSON body with the route's cap, writing the
// 413/400 bad() itself on failure (ok=false). tooLargeMsg is the 413
// string; the 400 string is always «درخواست نامعتبره.».
func cappedJSONBody(w http.ResponseWriter, r *http.Request, max int64, tooLargeMsg string) (any, bool) {
	v, tooLarge, ok := readJSONValue(r, max)
	if !ok {
		if tooLarge {
			bad(w, tooLargeMsg, 413)
		} else {
			bad(w, "درخواست نامعتبره.", 400)
		}
		return nil, false
	}
	return v, true
}

// isJSObject: typeof v === "object" && v !== null (arrays qualify).
func isJSObject(v any) bool {
	switch v.(type) {
	case map[string]any, []any:
		return true
	}
	return false
}

// jsField reads b[key] like JS property access: nil unless b is a JSON
// object holding the key (arrays/scalars read as undefined).
func jsField(b any, key string) any {
	if m, ok := b.(map[string]any); ok {
		return m[key]
	}
	return nil
}

// jsTrim mirrors String.prototype.trim (WhiteSpace + line terminators,
// incl. U+FEFF, which unicode.IsSpace misses).
func jsTrim(s string) string {
	return strings.Trim(s, " \t\n\v\f\r\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff")
}

// queryParam is URLSearchParams.get: first value wins, presence is
// distinguishable from an empty value. Parsed manually so a malformed
// %-escape stays literal (like Node) instead of dropping the pair
// (net/url's Query()).
func queryParam(r *http.Request, name string) (string, bool) {
	for _, pair := range strings.Split(r.URL.RawQuery, "&") {
		if pair == "" {
			continue
		}
		k, v, _ := strings.Cut(pair, "=")
		if unescapeQuery(k) == name {
			return unescapeQuery(v), true
		}
	}
	return "", false
}

func unescapeQuery(s string) string {
	if u, err := url.QueryUnescape(s); err == nil {
		return u
	}
	return strings.ReplaceAll(s, "+", " ")
}

// numberParam mirrors JS Number(string): blank is 0, 0x/0b/0o prefixes,
// Infinity, decimal/exponent; anything else NaN.
func numberParam(s string) float64 {
	s = jsTrim(s)
	if s == "" {
		return 0
	}
	switch s {
	case "Infinity", "+Infinity":
		return math.Inf(1)
	case "-Infinity":
		return math.Inf(-1)
	}
	if len(s) > 2 && s[0] == '0' {
		var base int
		switch s[1] {
		case 'x', 'X':
			base = 16
		case 'b', 'B':
			base = 2
		case 'o', 'O':
			base = 8
		}
		if base != 0 {
			n, err := strconv.ParseInt(s[2:], base, 64)
			if err != nil {
				return math.NaN()
			}
			return float64(n)
		}
	}
	// Go's ParseFloat also accepts "inf", hex floats and underscores,
	// none of which JS Number() accepts in a string.
	if strings.ContainsAny(s, "_xXpP") {
		return math.NaN()
	}
	n, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return math.NaN()
	}
	return n
}

// adminLimit/adminOffset mirror §13 pagination:
// limit = min(100, max(1, Number(param ?? dflt) || dflt)),
// offset = max(0, Number(param ?? 0) || 0). No integer truncation — a
// fractional value reaches SQL and errors there, like Node's 500.
func adminLimit(r *http.Request, dflt float64) float64 {
	n := dflt
	if v, present := queryParam(r, "limit"); present {
		n = numberParam(v)
	}
	if n == 0 || math.IsNaN(n) {
		n = dflt
	}
	return math.Min(100, math.Max(1, n))
}

func adminOffset(r *http.Request) float64 {
	n := 0.0
	if v, present := queryParam(r, "offset"); present {
		n = numberParam(v)
	}
	if math.IsNaN(n) {
		n = 0
	}
	return math.Max(0, n)
}

// adminRateLimited applies the shared 120/10min admin GET limit.
func adminRateLimited(w http.ResponseWriter, r *http.Request, bucket string) bool {
	return adminRateLimitedN(w, r, bucket, 120)
}

func adminRateLimitedN(w http.ResponseWriter, r *http.Request, bucket string, max int) bool {
	if rateLimited(r, bucket, max, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return true
	}
	return false
}

func noStoreJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, v)
}

// ── Toggles (audio / file-upload / carpet-theme) ────────────────────

// adminToggle is the shared §13 toggle body: auth, cap 8,000,
// {enabled:boolean} required, set the setting, answer the re-read
// effective value. No rate limit.
func adminToggle(w http.ResponseWriter, r *http.Request, setting string, effective func() bool) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	b, ok := cappedJSONBody(w, r, 8000, "پیام خیلی بلنده.")
	if !ok {
		return
	}
	enabled, isBool := jsField(b, "enabled").(bool)
	if !isJSObject(b) || !isBool {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	if enabled {
		setSetting(setting, "1")
	} else {
		setSetting(setting, "0")
	}
	noStoreJSON(w, map[string]any{"ok": true, "enabled": effective()})
}

func handleAdminAudio(w http.ResponseWriter, r *http.Request) {
	adminToggle(w, r, "audio_enabled", audioEnabled)
}

func handleAdminCarpetTheme(w http.ResponseWriter, r *http.Request) {
	adminToggle(w, r, "carpet_theme_enabled", carpetThemeEnabled)
}

func handleAdminPaidItems(w http.ResponseWriter, r *http.Request) {
	adminToggle(w, r, "paid_items_enabled", paidItemsEnabled)
}

func handleAdminPaidItemsTest(w http.ResponseWriter, r *http.Request) {
	adminToggle(w, r, "paid_items_admin_test_enabled", paidAdminTestEnabled)
}

// POST /api/admin/paid-prices: {prices:{kind:toman}} overrides the paid
// gift prices. Unknown kinds are ignored; one invalid price rejects the
// whole update. Answers the effective prices.
func handleAdminPaidPrices(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	b, ok := cappedJSONBody(w, r, 8000, "پیام خیلی بلنده.")
	if !ok {
		return
	}
	raw, isMap := jsField(b, "prices").(map[string]any)
	if !isMap {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	next := paidItemPrices()
	for k, v := range raw {
		if _, known := next[k]; !known {
			continue
		}
		n, isNum := v.(float64)
		if !isNum || math.IsNaN(n) || math.IsInf(n, 0) || math.Trunc(n) != n || n <= 0 || n > math.MaxInt32 {
			bad(w, "قیمت نامعتبره.", 400)
			return
		}
		next[k] = int64(n)
	}
	encoded, _ := json.Marshal(next)
	setSetting("paid_item_prices", string(encoded))
	noStoreJSON(w, map[string]any{"ok": true, "prices": paidItemPrices()})
}

// ── POST /api/admin/max-sofrehs ─────────────────────────────────────

func handleAdminMaxSofrehs(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	b, ok := cappedJSONBody(w, r, 8000, "پیام خیلی بلنده.")
	if !ok {
		return
	}
	max, isNum := jsField(b, "max").(float64)
	if !isJSObject(b) || !isNum || max != math.Trunc(max) || max < 0 || max > 1_000_000 {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	setSetting("max_sofrehs", strconv.Itoa(int(max)))
	noStoreJSON(w, map[string]any{"ok": true, "max": maxSofrehs(), "count": logicalSofrehCount()})
}

// ── POST /api/admin/capacity ────────────────────────────────────────
// Rolling-hour creation quota, without a deploy. 0 = no hourly limit.
// Guests are never limited by this.

func handleAdminCapacity(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	b, ok := cappedJSONBody(w, r, 8000, "پیام خیلی بلنده.")
	if !ok {
		return
	}
	hourly, isNum := jsField(b, "hourlyCap").(float64)
	if !isJSObject(b) || !isNum ||
		hourly != math.Trunc(hourly) || hourly < 0 || hourly > 100_000 {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	setSetting("hourly_cap", strconv.Itoa(int(hourly)))
	noStoreJSON(w, map[string]any{"ok": true, "capacity": capacityStats()})
}

// ── POST /api/admin/capacity/reset ────────────────────────────────
// Reset the rolling-hour window: creations before now stop counting
// and the latch clears, so creation reopens immediately.

func handleAdminCapacityReset(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	setSetting("hourly_reset_at", strconv.FormatInt(nowMs(), 10))
	setSetting("hourly_latched", "0")
	noStoreJSON(w, map[string]any{"ok": true, "capacity": capacityStats()})
}

// ── POST /api/admin/blocked-referrers ──────────────────────────────

func handleAdminBlockedReferrers(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	b, ok := cappedJSONBody(w, r, 8000, "پیام خیلی بلنده.")
	if !ok {
		return
	}
	if !isJSObject(b) {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	var entries []blockedReferrerEntry
	if raw, present := jsField(b, "entries").([]any); present {
		if len(raw) > 100 {
			bad(w, "درخواست نامعتبره.", 400)
			return
		}
		seen := map[string]bool{}
		for _, item := range raw {
			host, isStr := jsField(item, "host").(string)
			enabled, isBool := jsField(item, "enabled").(bool)
			h := normalizeHost(host)
			if !isJSObject(item) || !isStr || !isBool || h == "" {
				bad(w, "درخواست نامعتبره.", 400)
				return
			}
			if !seen[h] {
				seen[h] = true
				entries = append(entries, blockedReferrerEntry{Host: h, Enabled: enabled})
			}
		}
	} else if hosts, isStr := jsField(b, "hosts").(string); isStr {
		entries = parseBlockedReferrers(hosts)
	} else {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	if entries == nil {
		entries = []blockedReferrerEntry{}
	}
	setSetting("blocked_referrers", serializeBlockedReferrers(entries))
	noStoreJSON(w, map[string]any{"ok": true, "blockedReferrers": entries})
}

// ── POST /api/admin/contact-reply ───────────────────────────────────

func handleAdminContactReply(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	if rateLimited(r, "admin-contact-reply", 120, 10*60*1000) {
		bad(w, "زیادی درخواست فرستادی. کمی بعد دوباره امتحان کن.", 429)
		return
	}
	b, ok := cappedJSONBody(w, r, 16000, "جواب خیلی بلنده.")
	if !ok {
		return
	}
	if !isJSObject(b) {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	id, idOK := jsField(b, "id").(string)
	replyRaw, replyOK := jsField(b, "reply").(string)
	if !idOK || utf16Len(id) > 40 || !replyOK {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	// Whitespace-only clears the reply; anything else must clean to
	// ≤2000 code points.
	var reply *string
	if jsTrim(replyRaw) != "" {
		cleaned, ok := cleanText(replyRaw, 2000, true)
		if !ok {
			bad(w, "جواب حداکثر ۲۰۰۰ حرفه.", 400)
			return
		}
		reply = &cleaned
	}
	if !adminCanEditTicket(r, id) {
		w.WriteHeader(404)
		return
	}
	if !replyContact(id, reply) {
		w.WriteHeader(404)
		return
	}
	noStoreJSON(w, map[string]any{"ok": true, "reply": reply})
}

// ── POST /api/admin/contact-moderate ───────────────────────────────
//
// Close/reopen one ticket conversation, or block/unblock its sender
// from opening new tickets.
func handleAdminContactModerate(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	if rateLimited(r, "admin-contact-moderate", 120, 10*60*1000) {
		bad(w, "زیادی درخواست فرستادی. کمی بعد دوباره امتحان کن.", 429)
		return
	}
	b, ok := cappedJSONBody(w, r, 16000, "درخواست خیلی بلنده.")
	if !ok {
		return
	}
	if !isJSObject(b) {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	id, idOK := jsField(b, "id").(string)
	action, actionOK := jsField(b, "action").(string)
	if !idOK || utf16Len(id) > 40 || !actionOK {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	if !adminCanEditTicket(r, id) {
		w.WriteHeader(404)
		return
	}
	done := false
	switch action {
	case "close":
		done = setTicketClosed(id, true)
	case "reopen":
		done = setTicketClosed(id, false)
	case "block":
		done = setSenderBlocked(id, true)
	case "unblock":
		done = setSenderBlocked(id, false)
	default:
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	if !done {
		w.WriteHeader(404)
		return
	}
	noStoreJSON(w, map[string]any{"ok": true, "action": action})
}

// ── GET /api/admin/guests?id= ───────────────────────────────────────

func handleAdminGuests(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	if adminRateLimited(w, r, "admin-guests") {
		return
	}
	id, _ := queryParam(r, "id")
	if id == "" || utf16Len(id) > 64 || getSofreh(id) == nil {
		bad(w, "سفره پیدا نشد.", 404)
		return
	}
	total, rows := guestsOfChain(id)
	noStoreJSON(w, map[string]any{"total": total, "rows": rows})
}

// ── GET /api/admin/search?q=&filter=&deleted=&limit=&offset= ─────

type searchResult struct {
	total int
	rows  []AdminSofreh
	err   error
}

var (
	searchCachesMu sync.Mutex
	searchCaches   = map[string]*swrCache[searchResult]{}
)

func handleAdminSearch(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	if adminRateLimitedN(w, r, "admin-search", 600) {
		return
	}
	q, _ := queryParam(r, "q")
	q = truncateUTF16(q, 100)
	filter, present := queryParam(r, "filter")
	if !present {
		filter = "all"
	}
	showDeleted, _ := queryParam(r, "deleted")
	limit := adminLimit(r, 30)
	offset := adminOffset(r)
	switch filter {
	case "all", "empty", "full", "multi", "files", "voice", "upload", "reported":
	default:
		bad(w, "فیلتر نامعتبره.", 400)
		return
	}
	// Identical searches within 60s (debounce repeats, paging back,
	// retyping the same name) answer from a stale-while-revalidate
	// cache keyed by the params; named searches only aggregate the
	// matching chains (see searchSofrehs).
	key := q + "\x00" + filter + "\x00" + showDeleted + "\x00" + strconv.FormatFloat(limit, 'f', -1, 64) + "\x00" + strconv.FormatFloat(offset, 'f', -1, 64)
	searchCachesMu.Lock()
	cache, ok := searchCaches[key]
	if !ok {
		if len(searchCaches) > 64 {
			searchCaches = map[string]*swrCache[searchResult]{}
		}
		cache = &swrCache[searchResult]{}
		searchCaches[key] = cache
	}
	searchCachesMu.Unlock()
	res := cache.get(60_000, func() searchResult {
		total, rows, err := searchSofrehs(q, filter, showDeleted == "1", limit, offset)
		return searchResult{total: total, rows: rows, err: err}
	})
	if res.err != nil {
		log.Printf("admin search: %v", res.err)
		w.WriteHeader(500) // fractional limit/offset: SQLite throws, like Node
		return
	}
	noStoreJSON(w, map[string]any{"total": res.total, "rows": res.rows})
}

// ── GET /api/admin/more?kind=&limit=&offset= ───────────────────────

func handleAdminMore(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	if adminRateLimited(w, r, "admin-more") {
		return
	}
	kind, _ := queryParam(r, "kind")
	limit := adminLimit(r, 30)
	offset := adminOffset(r)
	switch kind {
	case "items":
		rows, err := moreItems(limit, offset)
		if err != nil {
			w.WriteHeader(500)
			return
		}
		noStoreJSON(w, map[string]any{"rows": rows})
	case "contacts":
		rows, err := moreContacts(limit, offset)
		if err != nil {
			w.WriteHeader(500)
			return
		}
		noStoreJSON(w, map[string]any{"rows": rows})
	default:
		bad(w, "درخواست نامعتبره.", 400)
	}
}

// ── GET /api/admin/hourly?scope= ────────────────────────────────────

func handleAdminHourly(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	if adminRateLimited(w, r, "admin-hourly") {
		return
	}
	scope, present := queryParam(r, "scope")
	if !present {
		scope = "today"
	}
	if !validHourScope(scope) {
		bad(w, "بازه نامعتبره.", 400)
		return
	}
	noStoreJSON(w, hourlyActivity(scope))
}

// ── GET /api/admin/hour?scope=&hour=&limit=&offset= ────────────────

func handleAdminHour(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	if adminRateLimited(w, r, "admin-hour") {
		return
	}
	scope, present := queryParam(r, "scope")
	if !present {
		scope = "today"
	}
	// hour = Number(param); a missing param is Number(null) = 0.
	hour := 0.0
	if v, present := queryParam(r, "hour"); present {
		hour = numberParam(v)
	}
	limit := adminLimit(r, 20)
	offset := adminOffset(r)
	if !validHourScope(scope) {
		bad(w, "بازه نامعتبره.", 400)
		return
	}
	if math.IsNaN(hour) || hour != math.Trunc(hour) || hour < 0 || hour > 23 {
		bad(w, "ساعت نامعتبره.", 400)
		return
	}
	total, rows, err := hourItems(scope, int(hour), limit, offset)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	noStoreJSON(w, map[string]any{"total": total, "rows": rows})
}

// ── GET /api/admin/referral-graph ───────────────────────────────────

// One node per sofreh with chain gift counts: the heaviest admin
// payload (~2.5MB JSON, ~0.66MB gzipped at 17k sofrehs), cached
// stale-while-revalidate for five minutes after first access;
// the graph is analytical, a few minutes of staleness is fine.
var referralGraphCache swrCache[[]ReferralNode]

func handleAdminReferralGraph(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	nodes := referralGraphCache.get(300_000, referralGraph)
	if nodes == nil {
		nodes = []ReferralNode{}
	}
	noStoreJSON(w, map[string]any{"nodes": nodes})
}
