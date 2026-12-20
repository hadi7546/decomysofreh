package app

import (
	"encoding/json"
	"net/http"
	"sort"
	"sync"
	"time"
)

// Public page (/public): total sofreh count and the public sofrehs as
// [id, name, itemCount, design] tuples only. A sofreh appears only if
// its owner opted in (is_public) AND it uses one of the 8 built-in
// carpet designs with no custom uploaded image — Hadi's rule:
// «فقط اونایی که انتخاب میکنن و فقط اونایی که از تصویر سفره های
// خودمون استفاده میکنن». The design key lets tiles render that
// carpet's palette/pattern; no custom image, guest names or letters
// ever leave the server. One query, payload cached in memory for
// 5 minutes, so the page stays cheap under the Yalda-night surge.

type publicPageTile [4]any // id, name, items, design

type publicPageData struct {
	Total       int              `json:"total"`
	PublicCount int              `json:"publicCount"`
	Top         []publicPageTile `json:"top"`
	Tiles       []publicPageTile `json:"tiles"`
}

var publicPageCache struct {
	sync.Mutex
	body  []byte
	until time.Time
}

// bustPublicPageCache drops the cached payload after an opt-in toggle
// or a design change so eligibility changes show up right away.
func bustPublicPageCache() {
	publicPageCache.Lock()
	publicPageCache.until = time.Time{}
	publicPageCache.Unlock()
}

// eligiblePublic is the one place the public-page rule lives: opt-in,
// built-in design only, no custom image. Design and image are uniform
// across a sofreh's pages (setSofrehDesign updates the whole group).
const eligiblePublic = `s.is_public = 1 AND s.deleted_at IS NULL
	AND s.design IN ('toranj','kashan','qashqai','termeh','gelim','lori','balochi','golvani')
	AND s.image IS NULL`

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
		`SELECT COUNT(DISTINCT s.group_id) FROM sofreh s WHERE ` + eligiblePublic,
	).Scan(&data.PublicCount); err != nil {
		return nil, err
	}
	// Every eligible public sofreh, newest first, capped so the payload
	// stays small. Top ranking is derived from this same scan.
	rows, err := sqldbRead.Query(`
		SELECT s.group_id, MIN(s.name), COUNT(i.id), MIN(s.design)
		FROM sofreh s LEFT JOIN item i ON i.sofreh_id = s.id
		WHERE ` + eligiblePublic + `
		GROUP BY s.group_id ORDER BY MIN(s.created_at) DESC LIMIT 2000`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	data.Tiles = []publicPageTile{}
	for rows.Next() {
		var id, name, design string
		var items int
		if err := rows.Scan(&id, &name, &items, &design); err != nil {
			return nil, err
		}
		data.Tiles = append(data.Tiles, publicPageTile{id, name, items, design})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	ranked := make([]publicPageTile, len(data.Tiles))
	copy(ranked, data.Tiles)
	sort.Slice(ranked, func(a, b int) bool {
		return ranked[a][2].(int) > ranked[b][2].(int)
	})
	if len(ranked) > 12 {
		ranked = ranked[:12]
	}
	data.Top = ranked
	body, err := json.Marshal(data)
	if err == nil {
		publicPageCache.body = body
		publicPageCache.until = time.Now().Add(5 * time.Minute)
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
	w.Header().Set("Cache-Control", "public, max-age=300, stale-while-revalidate=600")
	w.Header().Set("Content-Type", "application/json")
	w.Write(body)
}
