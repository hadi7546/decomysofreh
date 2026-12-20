package app

import (
	"encoding/json"
	"net/http"
	"sync"
	"time"
)

// Public page (/public): total sofreh count, ranking of the most-filled
// PUBLIC sofrehs and a mosaic of recent public ones. Only sofrehs whose
// owner opted in (is_public=1) are listed; no guest names or letters.
// The whole payload is cached in memory for a minute so the page stays
// cheap under the Yalda-night surge.

type publicPageSofreh struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Design string `json:"design"`
	Items  int    `json:"items"`
}

type publicPageTile struct {
	ID     string  `json:"id"`
	Name   string  `json:"name"`
	Design string  `json:"design"`
	Image  *string `json:"image"`
	Snow   bool    `json:"snow"`
}

type publicPageData struct {
	Total       int                `json:"total"`
	PublicCount int                `json:"publicCount"`
	Top         []publicPageSofreh `json:"top"`
	Recent      []publicPageSofreh `json:"recent"`
	Tiles       []publicPageTile   `json:"tiles"`
}

var publicPageCache struct {
	sync.Mutex
	body  []byte
	until time.Time
}

func publicPageQuery(order string, limit int) ([]publicPageSofreh, error) {
	rows, err := sqldbRead.Query(`
		SELECT s.group_id, MIN(s.name), MIN(s.design), COUNT(i.id)
		FROM sofreh s LEFT JOIN item i ON i.sofreh_id = s.id
		WHERE s.is_public = 1 AND s.deleted_at IS NULL
		GROUP BY s.group_id ORDER BY `+order+` LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []publicPageSofreh{}
	for rows.Next() {
		var s publicPageSofreh
		if err := rows.Scan(&s.ID, &s.Name, &s.Design, &s.Items); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func publicPageJSON() ([]byte, error) {
	publicPageCache.Lock()
	defer publicPageCache.Unlock()
	if time.Now().Before(publicPageCache.until) {
		return publicPageCache.body, nil
	}
	var data publicPageData
	if err := sqldbRead.QueryRow(
		`SELECT COUNT(DISTINCT group_id) FROM sofreh WHERE deleted_at IS NULL`,
	).Scan(&data.Total); err != nil {
		return nil, err
	}
	if err := sqldbRead.QueryRow(
		`SELECT COUNT(DISTINCT group_id) FROM sofreh WHERE is_public = 1 AND deleted_at IS NULL`,
	).Scan(&data.PublicCount); err != nil {
		return nil, err
	}
	var err error
	if data.Top, err = publicPageQuery("COUNT(i.id) DESC, MIN(s.created_at)", 30); err != nil {
		return nil, err
	}
	if data.Recent, err = publicPageQuery("MIN(s.created_at) DESC", 48); err != nil {
		return nil, err
	}
	// Carpet tiles: every opt-in public sofreh, capped so the payload
	// stays small; the canvas draws the 8 shared carpet arts, not items.
	rows, err := sqldbRead.Query(`
		SELECT s.group_id, MIN(s.name), MIN(s.design), MIN(s.image),
		       MAX(s.snow_paid AND s.snow_enabled)
		FROM sofreh s WHERE s.is_public = 1 AND s.deleted_at IS NULL
		GROUP BY s.group_id ORDER BY MIN(s.created_at) DESC LIMIT 2000`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	data.Tiles = []publicPageTile{}
	for rows.Next() {
		var t publicPageTile
		if err := rows.Scan(&t.ID, &t.Name, &t.Design, &t.Image, &t.Snow); err != nil {
			return nil, err
		}
		data.Tiles = append(data.Tiles, t)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	body, err := json.Marshal(data)
	if err == nil {
		publicPageCache.body = body
		publicPageCache.until = time.Now().Add(60 * time.Second)
	}
	return body, err
}

func handlePublicPage(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "public-page", 120, 60000) {
		bad(w, "کمی بعد دوباره امتحان کن.", 429)
		return
	}
	body, err := publicPageJSON()
	if err != nil {
		bad(w, "دریافت سفره‌ها ممکن نشد.", 500)
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
	w.Header().Set("Content-Type", "application/json")
	w.Write(body)
}
