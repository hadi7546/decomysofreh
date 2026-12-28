package app

import (
	"database/sql"
	"math"
	"strconv"
	"strings"
	"sync"
)

// ── Settings + sofreh cap ──────────────────────────────────────────

func getSetting(key string) *string { return getSettingOn(sqldbRead, key) }

func getSettingOn(db *sql.DB, key string) *string {
	var v string
	if err := db.QueryRow("SELECT value FROM settings WHERE key = ?", key).Scan(&v); err != nil {
		return nil
	}
	return &v
}

func setSetting(key, value string) {
	_, _ = sqldb.Exec("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value)
}

// File attach / voice notes are on unless the admin turned them off.
func fileUploadEnabled() bool {
	v := getSetting("file_upload_enabled")
	return v == nil || *v != "0"
}

func audioEnabled() bool {
	v := getSetting("audio_enabled")
	return v == nil || *v != "0"
}
func videoEnabled() bool {
	v := getSetting("video_enabled")
	return v == nil || *v != "0"
}

// Video messages (پیام ویدیویی) are public on all sofrehs (Hadi,
// 2026-12-21); the admin video_enabled toggle still gates them.
func videoEnabledForSofreh(_ string) bool {
	return videoEnabled()
}

// Carpet-matched page background is off unless the admin turned it on.
func carpetThemeEnabled() bool {
	v := getSetting("carpet_theme_enabled")
	return v != nil && *v == "1"
}

// Paid gifts are off unless the admin turned them on.
func paidItemsEnabled() bool {
	v := getSetting("paid_items_enabled")
	return v != nil && *v == "1"
}

// Admin-only test mode for paid gifts: on unless the admin turned it
// off, so Hadi can test the real Daramet flow on his own sofreh while
// the public toggle above stays off. Only a valid admin session ever
// sees the items through this path.
func paidAdminTestEnabled() bool {
	v := getSetting("paid_items_admin_test_enabled")
	return v == nil || *v != "0"
}

// normalizeHost reduces a pasted URL or hostname to a bare host:
// lowercase, no scheme, path, port, leading www. or trailing dot.
func normalizeHost(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	if i := strings.Index(s, "://"); i >= 0 {
		s = s[i+3:]
	}
	if i := strings.IndexAny(s, "/?#"); i >= 0 {
		s = s[:i]
	}
	if i := strings.LastIndex(s, ":"); i >= 0 {
		s = s[:i]
	}
	s = strings.TrimSuffix(s, ".")
	s = strings.TrimPrefix(s, "www.")
	return s
}

// blockedReferrerEntry is one admin-listed host with its toggle state.
type blockedReferrerEntry struct {
	Host    string `json:"host"`
	Enabled bool   `json:"enabled"`
}

// parseBlockedReferrers reads settings.blocked_referrers: one host per
// line (or comma separated). A leading "!" marks a host whose toggle is
// off: it stays listed but blocks nobody. Plain hosts are on, so lists
// saved before toggles existed keep blocking exactly as before.
func parseBlockedReferrers(raw string) []blockedReferrerEntry {
	out := []blockedReferrerEntry{}
	seen := map[string]bool{}
	for _, part := range strings.FieldsFunc(raw, func(r rune) bool { return r == '\n' || r == ',' }) {
		part = strings.TrimSpace(part)
		enabled := true
		if strings.HasPrefix(part, "!") {
			enabled = false
			part = strings.TrimSpace(part[1:])
		}
		if h := normalizeHost(part); h != "" && !seen[h] {
			seen[h] = true
			out = append(out, blockedReferrerEntry{Host: h, Enabled: enabled})
		}
	}
	return out
}

func serializeBlockedReferrers(entries []blockedReferrerEntry) string {
	lines := make([]string, 0, len(entries))
	for _, e := range entries {
		if e.Enabled {
			lines = append(lines, e.Host)
		} else {
			lines = append(lines, "!"+e.Host)
		}
	}
	return strings.Join(lines, "\n")
}

func blockedReferrerEntries() []blockedReferrerEntry {
	raw := getSetting("blocked_referrers")
	if raw == nil {
		return []blockedReferrerEntry{}
	}
	return parseBlockedReferrers(*raw)
}

// blockedReferrers is the enabled hosts whose visitors may not create a
// sofreh. Empty list blocks nobody.
func blockedReferrers() []string {
	var out []string
	for _, e := range blockedReferrerEntries() {
		if e.Enabled {
			out = append(out, e.Host)
		}
	}
	return out
}

// referrerBlocked reports whether a client-reported referrer host is on
// the blocklist, matching the host itself and its subdomains. The host
// comes from the browser (document.referrer), so this is a soft signal,
// not a security boundary.
func referrerBlocked(host string) bool {
	h := normalizeHost(host)
	if h == "" {
		return false
	}
	for _, b := range blockedReferrers() {
		if h == b || strings.HasSuffix(h, "."+b) {
			return true
		}
	}
	return false
}

// Total logical sofrehs (continuation pages share a group_id, count once).
func logicalSofrehCount() int { return logicalSofrehCountOn(sqldbRead) }

func logicalSofrehCountOn(db *sql.DB) int {
	var n int
	err := db.QueryRow("SELECT (SELECT COUNT(DISTINCT group_id) FROM sofreh WHERE group_id IS NOT NULL) + (SELECT COUNT(*) FROM sofreh WHERE group_id IS NULL)").Scan(&n)
	if err != nil {
		return 0
	}
	return n
}

// Sofreh cap, admin-editable (settings.max_sofrehs). Default 3000;
// 0 = unlimited; missing/invalid/negative/non-integer -> 3000.
func maxSofrehs() int { return maxSofrehsOn(sqldbRead) }

func maxSofrehsOn(db *sql.DB) int {
	raw := getSettingOn(db, "max_sofrehs")
	if raw == nil {
		return 3000
	}
	// JS Number(raw): "" and whitespace-only are 0
	s := strings.TrimSpace(*raw)
	if s == "" {
		return 0
	}
	n, err := strconv.ParseFloat(s, 64)
	if err != nil || math.IsNaN(n) || math.IsInf(n, 0) || n != math.Trunc(n) || n < 0 {
		return 3000
	}
	return int(n)
}

func sofrehCapReached() bool { return sofrehCapReachedOn(sqldbRead) }

// sofrehCapReachedOn: createSofreh re-checks on the write pool inside
// createMu, so the count it compares against cannot lag a concurrent
// create that just committed.
func sofrehCapReachedOn(db *sql.DB) bool {
	cap := maxSofrehsOn(db)
	return cap > 0 && logicalSofrehCountOn(db) >= cap
}

// Home-page variant: count cached 30s, cap read fresh (db.ts
// sofrehCapReachedCached).
var (
	capCacheMu    sync.Mutex
	capCacheAt    int64
	capCacheCount int
	capCacheSet   bool
)

func sofrehCapReachedCached() bool {
	cap := maxSofrehs()
	if cap == 0 {
		return false
	}
	capCacheMu.Lock()
	defer capCacheMu.Unlock()
	if !capCacheSet || nowMs()-capCacheAt > 30_000 {
		capCacheAt = nowMs()
		capCacheCount = logicalSofrehCount()
		capCacheSet = true
	}
	return capCacheCount >= cap
}
