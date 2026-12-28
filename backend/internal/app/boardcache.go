package app

import (
	"context"
	"database/sql"
	"slices"
	"strconv"
	"sync"
)

// In-process 2s memo for the live board body (GET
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
	boardMu         sync.Mutex
	boardCache      = map[string]*boardCacheEntry{}
	boardOrder      []string // insertion order, for oldest-first eviction
	boardGeneration uint64
)

// Every hit still checks visibility in SQLite. Avoid reading owner metadata
// and design fields just to choose the public cache key.
func boardVisibility(ctx context.Context, id string) (hideNames, visible bool) {
	if hidden[id] {
		return false, false
	}
	var hide int
	err := sqldbRead.QueryRowContext(ctx, "SELECT hide_names FROM sofreh WHERE id = ? AND deleted_at IS NULL", id).Scan(&hide)
	return hide != 0, err == nil
}

// boardCacheKey: "<requestedId>|<hideNames?1:0>".
func boardCacheKey(id string, hideNames bool) string {
	hide := 0
	if hideNames {
		hide = 1
	}
	return id + "|" + strconv.Itoa(hide)
}

// Capture the generation before reading the requested page or its board.
func boardCacheGeneration() uint64 {
	boardMu.Lock()
	defer boardMu.Unlock()
	return boardGeneration
}

func boardCacheGet(key string, generation uint64) (body []byte, etag string, ok bool) {
	boardMu.Lock()
	defer boardMu.Unlock()
	hit := boardCache[key]
	if generation != boardGeneration || hit == nil {
		return nil, "", false
	}
	if hit.expires <= nowMs() {
		delete(boardCache, key)
		i := slices.Index(boardOrder, key)
		boardOrder = slices.Delete(boardOrder, i, i+1)
		return nil, "", false
	}
	return hit.body, hit.etag, true
}

func boardCacheSet(key string, generation uint64, body []byte, etag string, pageIDs []string) {
	boardMu.Lock()
	defer boardMu.Unlock()
	if generation != boardGeneration {
		return
	}
	now := nowMs()
	if len(boardCache) >= boardCacheMax {
		// Expire entries and compact insertion order together in one pass.
		boardCacheRemoveLocked(func(entry *boardCacheEntry) bool {
			return entry.expires <= now
		})
	}
	if _, exists := boardCache[key]; !exists {
		if len(boardCache) >= boardCacheMax {
			delete(boardCache, boardOrder[0])
			boardOrder = slices.Delete(boardOrder, 0, 1)
		}
		boardOrder = append(boardOrder, key)
	}
	boardCache[key] = &boardCacheEntry{
		body:    body,
		etag:    etag,
		pageIDs: pageIDs,
		expires: now + boardCacheTTLms,
	}
}

// boardCacheBust removes entries whose chain contains pageID and prevents
// reads already in flight from publishing snapshots made before the change.
func boardCacheBust(pageID string) {
	boardMu.Lock()
	defer boardMu.Unlock()
	boardGeneration++
	boardCacheRemoveLocked(func(entry *boardCacheEntry) bool {
		return slices.Contains(entry.pageIDs, pageID)
	})
}

// Caller holds boardMu.
func boardCacheRemoveLocked(remove func(*boardCacheEntry) bool) {
	boardOrder = slices.DeleteFunc(boardOrder, func(key string) bool {
		if !remove(boardCache[key]) {
			return false
		}
		delete(boardCache, key)
		return true
	})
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
