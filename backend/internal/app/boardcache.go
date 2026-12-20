package app

import (
	"context"
	"database/sql"
	"strconv"
	"sync"
)

// In-process 2s memo for the live board body (board-cache.ts, GET
// /api/sofreh/{id}/items). Keyed by requested id + hide-names state;
// placement and move bust every entry whose chain contains the touched
// page, so the placer (and anyone polling that chain) sees fresh data
// immediately.
const (
	boardCacheTTLms = 2_000
	boardCacheMax   = 500
)

type boardCacheEntry struct {
	body    []byte
	etag    string
	pageIDs []string
	expires int64
}

var (
	boardMu    sync.Mutex
	boardCache = map[string]*boardCacheEntry{}
	boardOrder []string // insertion order, for oldest-first eviction
)

// boardCacheKey: "<requestedId>|<hideNames?1:0>".
func boardCacheKey(id string, hideNames bool) string {
	hide := 0
	if hideNames {
		hide = 1
	}
	return id + "|" + strconv.Itoa(hide)
}

func boardCacheGet(key string) (body []byte, etag string, ok bool) {
	boardMu.Lock()
	defer boardMu.Unlock()
	hit, found := boardCache[key]
	if !found {
		return nil, "", false
	}
	if hit.expires <= nowMs() {
		boardCacheDeleteLocked(key)
		return nil, "", false
	}
	return hit.body, hit.etag, true
}

func boardCacheSet(key string, body []byte, etag string, pageIDs []string) {
	boardMu.Lock()
	defer boardMu.Unlock()
	if len(boardCache) >= boardCacheMax {
		// drop expired first, then oldest; entries live 2s so this stays tiny
		now := nowMs()
		for k, v := range boardCache {
			if v.expires <= now {
				boardCacheDeleteLocked(k)
			}
		}
		for len(boardCache) >= boardCacheMax && len(boardOrder) > 0 {
			boardCacheDeleteLocked(boardOrder[0])
		}
	}
	if _, exists := boardCache[key]; !exists {
		boardOrder = append(boardOrder, key)
	}
	boardCache[key] = &boardCacheEntry{
		body:    body,
		etag:    etag,
		pageIDs: pageIDs,
		expires: nowMs() + boardCacheTTLms,
	}
}

// boardCacheBust deletes every entry whose chain contains pageID.
func boardCacheBust(pageID string) {
	boardMu.Lock()
	defer boardMu.Unlock()
	for k, v := range boardCache {
		for _, id := range v.pageIDs {
			if id == pageID {
				boardCacheDeleteLocked(k)
				break
			}
		}
	}
}

// Caller holds boardMu.
func boardCacheDeleteLocked(key string) {
	if _, ok := boardCache[key]; !ok {
		return
	}
	delete(boardCache, key)
	for i, k := range boardOrder {
		if k == key {
			boardOrder = append(boardOrder[:i], boardOrder[i+1:]...)
			break
		}
	}
}

type boardPage struct {
	ID          string       `json:"id"`
	Design      string       `json:"design"`
	Image       *string      `json:"image"`
	HideNames   bool         `json:"hideNames"`
	Cat         bool         `json:"cat"`
	CatPosition string       `json:"catPosition"`
	CatMovable  bool         `json:"catMovable"`
	CatX        *float64     `json:"catX"`
	CatY        *float64     `json:"catY"`
	Snow        bool         `json:"snow"`
	Items       []PublicItem `json:"items"`
}

// Read all pages and visible items in one SQLite snapshot. Keep the report
// filter in the join so pages with no visible items still appear.
func loadBoardPages(ctx context.Context, id string) ([]boardPage, error) {
	rows, err := sqldbRead.QueryContext(ctx, `
		SELECT s.id, s.design, s.image, s.hide_names, s.snow_paid AND s.snow_enabled, s.cat_paid AND s.cat, s.cat_position, s.cat_movable, s.cat_x, s.cat_y,
		       i.id, i.kind, i.x, i.y, CASE WHEN s.hide_names THEN '' ELSE i.guest END, i.admin_item
		FROM sofreh root
		JOIN sofreh s ON s.group_id = COALESCE(NULLIF(root.group_id,''),root.id)
		              OR s.id = COALESCE(NULLIF(root.group_id,''),root.id)
		LEFT JOIN item i ON i.sofreh_id = s.id AND i.reported = 0
		WHERE root.id = ? AND root.deleted_at IS NULL AND s.deleted_at IS NULL
		ORDER BY s.page, s.created_at, s.id, i.created_at, i.rowid`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	pages := []boardPage{}
	for rows.Next() {
		var p boardPage
		var itemID sql.NullString
		var kind, guest sql.NullString
		var x, y, catX, catY sql.NullFloat64
		var admin sql.NullBool
		if err := rows.Scan(&p.ID, &p.Design, &p.Image, &p.HideNames, &p.Snow, &p.Cat, &p.CatPosition, &p.CatMovable, &catX, &catY, &itemID, &kind, &x, &y, &guest, &admin); err != nil {
			return nil, err
		}
		if catX.Valid && catY.Valid {
			xv, yv := catX.Float64, catY.Float64
			p.CatX, p.CatY = &xv, &yv
		}
		if len(pages) == 0 || pages[len(pages)-1].ID != p.ID {
			p.Items = []PublicItem{}
			pages = append(pages, p)
		}
		if itemID.Valid {
			page := &pages[len(pages)-1]
			page.Items = append(page.Items, PublicItem{ID: itemID.String, Kind: kind.String, X: x.Float64, Y: y.Float64, Guest: guest.String, Admin: admin.Bool})
		}
	}
	return pages, rows.Err()
}
