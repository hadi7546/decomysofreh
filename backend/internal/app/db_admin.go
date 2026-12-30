package app

import (
	"database/sql"
	"log"
	"math"
	"strconv"
	"strings"
	"time"
)

// ── Admin ──────────────────────────────────────────────────────────

// Tehran day boundaries as fixed UTC+3:30 offsets (Iran dropped DST in 2022)
const (
	tehranOffsetMs = int64(12_600_000)
	dayMs          = int64(86_400_000)
)

func dayIndex(t int64) int64 { return floorDiv(t+tehranOffsetMs, dayMs) }
func dayStart(t int64) int64 { return dayIndex(t)*dayMs - tehranOffsetMs }

func floorDiv(a, b int64) int64 {
	q := a / b
	if a%b != 0 && (a < 0) != (b < 0) {
		q--
	}
	return q
}

type AdminStats struct {
	Sofrehs      int     `json:"sofrehs"`
	Items        int     `json:"items"`
	SofrehsToday int     `json:"sofrehsToday"`
	ItemsToday   int     `json:"itemsToday"`
	PeopleToday  int     `json:"peopleToday"`
	SofrehsWeek  int     `json:"sofrehsWeek"`
	ItemsWeek    int     `json:"itemsWeek"`
	Pages        int     `json:"pages"`
	FullPages    int     `json:"fullPages"`
	Unread       int     `json:"unread"`
	Contacts     int     `json:"contacts"`
	AvgItems     float64 `json:"avgItems"`
	MaxSofrehs   int     `json:"maxSofrehs"`
}

// adminStats: one grouped sofreh can span several physical rows ("pages");
// admin counts it once.
func adminStats() AdminStats {
	today := dayStart(nowMs())
	week := today - 6*dayMs
	var s AdminStats
	// Page-0 rows stand for one logical sofreh each (group_id is
	// backfilled at startup), so plain counts replace the old
	// COUNT(DISTINCT group_id) scans.
	err := sqldbRead.QueryRow(`
		SELECT
			(SELECT COUNT(*) FROM sofreh WHERE page = 0),
			(SELECT COUNT(*) FROM item),
			(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at >= ?),
			(SELECT COUNT(*) FROM item WHERE created_at >= ?),
			(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at >= ?),
			(SELECT COUNT(*) FROM item WHERE created_at >= ?),
			(SELECT COUNT(*) FROM sofreh),
			(SELECT COUNT(DISTINCT group_id) FROM sofreh WHERE page > 0),
			(SELECT COUNT(*) FROM contact WHERE read = 0 AND archived_at IS NULL),
			(SELECT COUNT(*) FROM contact WHERE archived_at IS NULL)`,
		today, today, week, week).Scan(
		&s.Sofrehs, &s.Items, &s.SofrehsToday, &s.ItemsToday,
		&s.SofrehsWeek, &s.ItemsWeek, &s.Pages, &s.FullPages, &s.Unread, &s.Contacts)
	if err != nil {
		return s
	}
	s.PeopleToday = cachedGuestsToday()
	if s.Sofrehs > 0 {
		s.AvgItems = math.Round(float64(s.Items)/float64(s.Sofrehs)*10) / 10
	}
	s.MaxSofrehs = maxSofrehs()
	return s
}

type AdminDay struct {
	Day     int64 `json:"day"`
	Sofrehs int   `json:"sofrehs"`
	Items   int   `json:"items"`
}

// adminActivity: newest `days` days, oldest first, zero-filled.
func adminActivity(days int) []AdminDay {
	first := dayIndex(nowMs()) - int64(days) + 1
	since := first*dayMs - tehranOffsetMs
	count := func(name, query string) map[int64]int {
		start := time.Now()
		defer func() {
			log.Printf("dashboard stats query %s took %s", name, time.Since(start).Round(time.Millisecond))
		}()
		rows, err := sqldbRead.Query(query, tehranOffsetMs, dayMs, since)
		if err != nil {
			return map[int64]int{}
		}
		defer rows.Close()
		m := map[int64]int{}
		for rows.Next() {
			var d, n int64
			if err := rows.Scan(&d, &n); err == nil {
				m[d] = int(n)
			}
		}
		return m
	}
	items := count("series.items", "SELECT CAST((created_at + ?) / ? AS INTEGER) AS d, COUNT(*) AS n FROM item WHERE created_at >= ? GROUP BY d")
	sofrehs := count("series.sofrehs", "SELECT CAST((created_at + ?) / ? AS INTEGER) AS d, COUNT(*) AS n FROM sofreh WHERE page = 0 AND created_at >= ? GROUP BY d")
	out := make([]AdminDay, 0, days)
	for i := 0; i < days; i++ {
		d := first + int64(i)
		out = append(out, AdminDay{Day: d*dayMs - tehranOffsetMs, Sofrehs: sofrehs[d], Items: items[d]})
	}
	return out
}

type AdminSofreh struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Design    string `json:"design"`
	CreatedAt int64  `json:"created_at"`
	Items     int    `json:"items"`
	Pages     int    `json:"pages"`
	Last      int64  `json:"last"`
	HideNames bool   `json:"hideNames"`
	Deleted   bool   `json:"deleted,omitempty"`
}

// chainAgg: one aggregate row per logical sofreh (chain). Items are
// aggregated once per physical page (per) and summed across the chain;
// the old shape joined every item to its sofreh and aggregated item
// twice, which cost several full scans of the wide item table.
// "latest" is the chain's last page (highest page, then newest, then
// lowest rowid on ties).
const chainAgg = `per AS MATERIALIZED (
    SELECT sofreh_id, COUNT(*) AS items, MAX(created_at) AS last_item,
      SUM(file_stored IS NOT NULL) AS files, SUM(audio_enc IS NOT NULL) AS voices
    FROM item GROUP BY sofreh_id
  ),
  agg AS MATERIALIZED (
    SELECT c.k, c.pages, c.first_at, c.last_page_at,
      l.id AS latest_id, l.name AS latest_name, l.design AS latest_design, l.hide_names AS latest_hide_names,
      l.created_at AS latest_created_at, l.rid AS latest_rid,
      c.items, c.last_item, c.files, c.voices, c.deleted, COALESCE(li.items, 0) AS latestItems
    FROM (SELECT COALESCE(s.group_id, s.id) AS k, COUNT(*) AS pages, MIN(s.created_at) AS first_at, MAX(s.created_at) AS last_page_at,
        COALESCE(SUM(g.items), 0) AS items, MAX(g.last_item) AS last_item,
        COALESCE(SUM(g.files), 0) AS files, COALESCE(SUM(g.voices), 0) AS voices,
        MAX(s.deleted_at IS NOT NULL) AS deleted
      FROM sofreh s LEFT JOIN per g ON g.sofreh_id = s.id
      GROUP BY k) c
    JOIN (SELECT id, name, design, hide_names, created_at, k, rid FROM (
        SELECT id, name, design, hide_names, created_at, COALESCE(group_id, id) AS k, rowid AS rid,
          ROW_NUMBER() OVER (PARTITION BY COALESCE(group_id, id) ORDER BY page DESC, created_at DESC, rowid ASC) AS rn
        FROM sofreh) WHERE rn = 1) l ON l.k = c.k
    LEFT JOIN per li ON li.sofreh_id = l.id
  )`

func scanAdminSofreh(scan func(...any) error) (AdminSofreh, error) {
	var r AdminSofreh
	var hide, deleted int
	err := scan(&r.ID, &r.Name, &r.Design, &r.CreatedAt, &r.Items, &r.Pages, &r.Last, &hide, &deleted)
	r.HideNames = hide != 0
	r.Deleted = deleted != 0
	return r, err
}

// recentSofrehs: one row per logical sofreh (latest page wins), newest
// activity first.
func recentSofrehs(limit int) []AdminSofreh {
	rows, err := sqldbRead.Query(`
		WITH `+chainAgg+`
		SELECT latest_id AS id, latest_name AS name, latest_design AS design, first_at AS created_at, items, pages,
			MAX(COALESCE(last_item, 0), latest_created_at) AS last, latest_hide_names AS hideNames, deleted
		FROM agg
		WHERE deleted = 0
		ORDER BY last DESC, latest_rid ASC
		LIMIT ?`, limit)
	if err != nil {
		log.Printf("recent sofrehs: %v", err)
		return nil
	}
	defer rows.Close()
	out := []AdminSofreh{}
	for rows.Next() {
		r, err := scanAdminSofreh(rows.Scan)
		if err != nil {
			continue
		}
		out = append(out, r)
	}
	return out
}

type AdminTopSofreh struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Design string `json:"design"`
	Items  int    `json:"items"`
	Pages  int    `json:"pages"`
}

// topSofrehs: busiest logical sofrehs by gift count (pages grouped).
func topSofrehs(limit int) []AdminTopSofreh {
	rows, err := sqldbRead.Query(`
		WITH `+chainAgg+`
		SELECT latest_id AS id, latest_name AS name, latest_design AS design, items, pages, last_page_at AS last
		FROM agg
		WHERE deleted = 0
		ORDER BY items DESC, last DESC, latest_rid ASC
		LIMIT ?`, limit)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := []AdminTopSofreh{}
	for rows.Next() {
		var r AdminTopSofreh
		var last int64
		if err := rows.Scan(&r.ID, &r.Name, &r.Design, &r.Items, &r.Pages, &last); err != nil {
			continue
		}
		out = append(out, r)
	}
	return out
}

type AdminItem struct {
	ID        string `json:"id"`
	Guest     string `json:"guest"`
	Kind      string `json:"kind"`
	Sofreh    string `json:"sofreh"`
	SofrehID  string `json:"sofrehId"`
	CreatedAt int64  `json:"created_at"`
}

const adminItemCols = "i.id, i.guest, i.kind, s.name AS sofreh, s.id AS sofrehId, i.created_at"

func scanAdminItems(rows *sql.Rows) []AdminItem {
	defer rows.Close()
	out := []AdminItem{}
	for rows.Next() {
		var r AdminItem
		if err := rows.Scan(&r.ID, &r.Guest, &r.Kind, &r.Sofreh, &r.SofrehID, &r.CreatedAt); err != nil {
			continue
		}
		out = append(out, r)
	}
	return out
}

// moreItems: all items, newest first (reported included, real names).
// limit/offset float64: admin pagination params pass through untruncated
// (fractional => SQLite datatype mismatch => error, like Node's 500).
func moreItems(limit, offset float64) ([]AdminItem, error) {
	rows, err := sqldbRead.Query(`
		SELECT `+adminItemCols+`
		FROM item i JOIN sofreh s ON s.id = i.sofreh_id
		ORDER BY i.created_at DESC
		LIMIT ? OFFSET ?`, limit, offset)
	if err != nil {
		return nil, err
	}
	return scanAdminItems(rows), nil
}

func recentItems(limit int) []AdminItem {
	rows, _ := moreItems(float64(limit), 0)
	return rows
}

// searchSofrehs: server-side search across ALL logical sofrehs; page 0
// stands for the group (name/design/last base), id points at the latest
// page. q matches page-0 name LIKE %q% with % _ \ escaped. Filters over
// chain aggregates; item counts include reported. Unknown filter behaves
// as "all" here — the handler 400s before calling.
func searchSofrehs(q, filter string, showDeleted bool, limit, offset float64) (int, []AdminSofreh, error) {
	filterSQL := map[string]string{
		"all":      "1 = 1",
		"empty":    "g.items = 0",
		"full":     "g.latestItems >= " + strconv.Itoa(maxItems),
		"multi":    "g.pages > 1",
		"files":    "g.files > 0",
		"voice":    "g.voices > 0",
		"reported": "g.k IN (SELECT COALESCE(s.group_id,s.id) FROM item i JOIN sofreh s ON s.id=i.sofreh_id WHERE i.reported=1 AND s.deleted_at IS NULL)",
		"upload":   "g.design = 'upload'",
	}[filter]
	if filterSQL == "" {
		filterSQL = "1 = 1"
	}
	esc := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q)
	pattern := "%" + esc + "%"

	// With a name query, aggregate only the matching chains: the old
	// shape ran the full chainAgg over every item (~0.5s at 98k items
	// on the live server) for every distinct keystroke, even when the
	// name matched a handful of sofrehs. Candidates are the page-0
	// rows whose name matches; pages/per then touch only those
	// chains. A filter-only search (empty q) still needs every chain.
	var inner string
	var innerParams []any
	if q != "" {
		inner = `WITH cand AS MATERIALIZED (
        SELECT id, name, design, created_at, rowid AS rid, COALESCE(group_id, id) AS k
        FROM sofreh WHERE page = 0 AND (name LIKE ? ESCAPE '\' OR username = lower(?) OR COALESCE(group_id,id) IN (SELECT COALESCE(group_id,id) FROM sofreh WHERE id = ?))
      ),
      pages AS MATERIALIZED (
        SELECT s.id, COALESCE(s.group_id, s.id) AS k, s.page, s.created_at,
          s.name, s.design, s.hide_names, s.deleted_at, s.rowid AS rid
        FROM sofreh s WHERE COALESCE(s.group_id, s.id) IN (SELECT k FROM cand)
      ),
      per AS MATERIALIZED (
        SELECT sofreh_id, COUNT(*) AS items, MAX(created_at) AS last_item,
          SUM(file_stored IS NOT NULL) AS files, SUM(audio_enc IS NOT NULL) AS voices
        FROM item WHERE sofreh_id IN (SELECT id FROM pages) GROUP BY sofreh_id
      ),
      agg AS MATERIALIZED (
        SELECT c.k, c.pages, c.first_at,
          l.id AS latest_id, l.hide_names AS latest_hide_names,
          c.items, c.last_item, c.files, c.voices, c.deleted, COALESCE(li.items, 0) AS latestItems
        FROM (SELECT p.k, COUNT(*) AS pages, MIN(p.created_at) AS first_at,
            COALESCE(SUM(g.items), 0) AS items, MAX(g.last_item) AS last_item,
            COALESCE(SUM(g.files), 0) AS files, COALESCE(SUM(g.voices), 0) AS voices,
            MAX(p.deleted_at IS NOT NULL) AS deleted
          FROM pages p LEFT JOIN per g ON g.sofreh_id = p.id
          GROUP BY p.k) c
        JOIN (SELECT id, hide_names, k FROM (
            SELECT id, hide_names, k,
              ROW_NUMBER() OVER (PARTITION BY k ORDER BY page DESC, created_at DESC, rid ASC) AS rn
            FROM pages) WHERE rn = 1) l ON l.k = c.k
        LEFT JOIN per li ON li.sofreh_id = l.id
      )
      SELECT a.k AS k, a.latest_id AS id, s.name, s.design, a.first_at AS created_at, a.items, a.pages,
        MAX(COALESCE(a.last_item, 0), s.created_at) AS last, a.latestItems, a.files, a.voices, s.rid AS rid, a.latest_hide_names AS hideNames, a.deleted
      FROM cand s
      JOIN agg a ON a.k = s.k`
		innerParams = []any{pattern, strings.TrimPrefix(q, "@"), q}
	} else {
		inner = `WITH ` + chainAgg + `
      SELECT a.k AS k, a.latest_id AS id, s.name, s.design, a.first_at AS created_at, a.items, a.pages,
        MAX(COALESCE(a.last_item, 0), s.created_at) AS last, a.latestItems, a.files, a.voices, s.rowid AS rid, a.latest_hide_names AS hideNames, a.deleted
      FROM sofreh s
      JOIN agg a ON a.k = COALESCE(s.group_id, s.id)
      WHERE s.page = 0 AND s.name LIKE ? ESCAPE '\'`
		innerParams = []any{pattern}
	}
	where := `WHERE ` + filterSQL
	if !showDeleted {
		// Owner soft-deleted (restorable for a day, then purged):
		// hidden from the panel list unless explicitly shown.
		where += ` AND g.deleted = 0`
	}
	rows, err := sqldbRead.Query(`
		SELECT g.id, g.name, g.design, g.created_at, g.items, g.pages, g.last, g.hideNames, g.deleted, COUNT(*) OVER () AS total
		FROM (`+inner+`) g
		`+where+`
		ORDER BY g.last DESC, g.rid ASC
		LIMIT ? OFFSET ?`, append(append([]any{}, innerParams...), limit, offset)...)
	if err != nil {
		return 0, nil, err
	}
	{
		out := []AdminSofreh{}
		total := 0
		for rows.Next() {
			var r AdminSofreh
			var hide, deleted int
			if err := rows.Scan(&r.ID, &r.Name, &r.Design, &r.CreatedAt, &r.Items, &r.Pages, &r.Last, &hide, &deleted, &total); err != nil {
				continue
			}
			r.HideNames = hide != 0
			r.Deleted = deleted != 0
			out = append(out, r)
		}
		rows.Close()
		if len(out) > 0 {
			return total, out, nil
		}
	}
	// empty page: count-only fallback so total stays correct past the end
	var total int
	err = sqldbRead.QueryRow(`
		SELECT COUNT(*) AS n FROM (`+inner+`) g `+where, innerParams...).Scan(&total)
	if err != nil {
		return 0, nil, err
	}
	return total, []AdminSofreh{}, nil
}

type AdminGuest struct {
	ID        string `json:"id"`
	Guest     string `json:"guest"`
	Kind      string `json:"kind"`
	Page      int    `json:"page"`
	CreatedAt int64  `json:"created_at"`
	Voice     bool   `json:"voice"`
	File      bool   `json:"file"`
	Reported  bool   `json:"reported"`
}

// guestsOfChain: who placed what on one logical sofreh, chain-wide,
// newest first, rows capped at 500 (total is the full chain count).
// Message text is never selected; hide-names does not affect this view.
// Caller checks the sofreh exists (and is not hidden) first.
func guestsOfChain(id string) (int, []AdminGuest) {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	rows, err := sqldbRead.Query(`
		SELECT i.id, i.guest, i.kind, s.page, i.created_at,
			(i.audio_enc IS NOT NULL) AS voice, (i.file_stored IS NOT NULL) AS file, i.reported
		FROM item i JOIN sofreh s ON s.id = i.sofreh_id
		WHERE s.group_id = ? OR s.id = ?
		ORDER BY i.created_at DESC
		LIMIT 500`, groupID, groupID)
	out := []AdminGuest{}
	if err == nil {
		for rows.Next() {
			var g AdminGuest
			var voice, file, reported int
			if err := rows.Scan(&g.ID, &g.Guest, &g.Kind, &g.Page, &g.CreatedAt, &voice, &file, &reported); err != nil {
				continue
			}
			g.Voice = voice != 0
			g.File = file != 0
			g.Reported = reported != 0
			out = append(out, g)
		}
		rows.Close()
	}
	var total int
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE s.group_id = ? OR s.id = ?", groupID, groupID).Scan(&total)
	return total, out
}
