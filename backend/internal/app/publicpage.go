package app

import (
	"encoding/base64"
	"encoding/json"
	"math"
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

type publicPageTile [5]any // id, name, items, design, dots (base64: x,y,kind bytes per item)

type publicItemStat struct {
	Kind  string `json:"kind"`
	Count int    `json:"count"`
}

type publicPageData struct {
	Total       int              `json:"total"`
	PublicCount int              `json:"publicCount"`
	TotalItems  int              `json:"totalItems"`
	ItemStats   []publicItemStat `json:"itemStats"`
	Top         []publicPageTile `json:"top"`
	Tiles       []publicPageTile `json:"tiles"`
}

// Item kinds in wire order; the frontend maps the index to a name/color.
var publicItemKinds = []string{"watermelon", "pomegranate", "ajil", "tangerine", "persimmon", "beetroot", "candle", "tea", "teaglass", "divan", "shirini", "basloogh", "masghati", "pumpkin", "termeh", "chocolate", "pinecone", "flowerpot"}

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
const eligiblePublic = `s.page = 0 AND s.is_public = 1 AND s.deleted_at IS NULL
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
		`SELECT COUNT(*) FROM sofreh WHERE page = 0 AND deleted_at IS NULL`,
	).Scan(&data.Total); err != nil {
		return nil, err
	}
	if err := sqldbRead.QueryRow(
		`SELECT COUNT(*) FROM sofreh s INDEXED BY sofreh_public WHERE ` + eligiblePublic,
	).Scan(&data.PublicCount); err != nil {
		return nil, err
	}
	// Every eligible public sofreh, newest first, capped so the payload
	// stays small. Top ranking is derived from this same scan.
	// INDEXED BY is load-bearing: without it the planner walks every
	// page-0 sofreh (79k wide rows) instead of the small partial
	// sofreh_public index, and the payload took ~18s live, past the
	// frontend's fetch timeout, so /public never loaded.
	rows, err := sqldbRead.Query(`
		SELECT s.group_id, s.name, s.design,
			(SELECT COUNT(*) FROM sofreh p JOIN item i ON i.sofreh_id = p.id
			 WHERE p.group_id = s.group_id)
		FROM sofreh s INDEXED BY sofreh_public
		WHERE ` + eligiblePublic + `
		ORDER BY s.created_at DESC LIMIT 2000`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	data.Tiles = []publicPageTile{}
	for rows.Next() {
		var id, name, design string
		var items int
		if err := rows.Scan(&id, &name, &design, &items); err != nil {
			return nil, err
		}
		data.Tiles = append(data.Tiles, publicPageTile{id, name, items, design, ""})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Item dots: real positions, capped per sofreh, packed 3 bytes/dot
	// (x, y as 0-255, kind index) and base64'd to keep payload small.
	kindIdx := map[string]byte{}
	for i, k := range publicItemKinds {
		kindIdx[k] = byte(i)
	}
	byID := map[string]int{}
	for i, t := range data.Tiles {
		byID[t[0].(string)] = i
	}
	dots := make([][]byte, len(data.Tiles))
	kindCounts := map[string]int{}
	irows, err := sqldbRead.Query(`
		SELECT s.group_id, i.kind, i.x, i.y
		FROM sofreh s INDEXED BY sofreh_public
		JOIN sofreh p ON p.group_id = s.group_id
		JOIN item i ON i.sofreh_id = p.id
		WHERE ` + eligiblePublic)
	if err != nil {
		return nil, err
	}
	for irows.Next() {
		var gid, kind string
		var x, y float64
		if err := irows.Scan(&gid, &kind, &x, &y); err != nil {
			irows.Close()
			return nil, err
		}
		data.TotalItems++
		kindCounts[kind]++
		if ti, ok := byID[gid]; ok && len(dots[ti]) < 35*3 {
			clamp := func(v float64) byte { return byte(math.Max(0, math.Min(255, math.Round(v*255)))) }
			dots[ti] = append(dots[ti], clamp(x), clamp(y), kindIdx[kind])
		}
	}
	if err := irows.Err(); err != nil {
		irows.Close()
		return nil, err
	}
	irows.Close()
	for i := range data.Tiles {
		if len(dots[i]) > 0 {
			data.Tiles[i][4] = base64.StdEncoding.EncodeToString(dots[i])
		}
	}
	// Per-kind stats, counted in the dots loop above (a separate
	// GROUP BY scan over item was another multi-second query).
	data.ItemStats = []publicItemStat{}
	for kind, count := range kindCounts {
		data.ItemStats = append(data.ItemStats, publicItemStat{Kind: kind, Count: count})
	}
	sort.Slice(data.ItemStats, func(a, b int) bool {
		return data.ItemStats[a].Count > data.ItemStats[b].Count
	})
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
