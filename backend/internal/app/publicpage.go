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

// Public page (/public): every sofreh as [id, name, itemCount, design]
// tuples, at Hadi's order (2026-12-23, «پابلیک رو با همه سفره‌ها فعال
// کن»). Custom uploaded images still never leave the server: an
// upload-design sofreh renders with a built-in palette instead. No
// guest names or letters. Payload cached in memory for 5 minutes.

type publicPageTile [6]any // id, name, items, design, dots (base64), custom image file (upload design only)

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

// eligiblePublic is the one place the public-page rule lives: every
// live sofreh, first page only.
const eligiblePublic = `s.page = 0 AND s.deleted_at IS NULL`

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
		`SELECT COUNT(*) FROM sofreh s WHERE ` + eligiblePublic,
	).Scan(&data.PublicCount); err != nil {
		return nil, err
	}
	// Every sofreh, newest first. Item counts come from the dots scan
	// below, so this stays one plain table walk.
	rows, err := sqldbRead.Query(`
		SELECT s.group_id, s.name,
			CASE WHEN s.design IN ('toranj','kashan','qashqai','termeh','gelim','lori','balochi','golvani')
				THEN s.design ELSE 'toranj' END,
			CASE WHEN s.design = 'upload' THEN COALESCE(s.image,'') ELSE '' END
		FROM sofreh s
		WHERE ` + eligiblePublic + `
		ORDER BY s.created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	data.Tiles = []publicPageTile{}
	for rows.Next() {
		var id, name, design, image string
		if err := rows.Scan(&id, &name, &design, &image); err != nil {
			return nil, err
		}
		data.Tiles = append(data.Tiles, publicPageTile{id, name, 0, design, "", image})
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
	// One pass over item joined to its page row for the group id; the
	// old self-join through page 0 made the all-sofrehs payload build
	// run past the frontend proxy timeout.
	irows, err := sqldbRead.Query(`
		SELECT p.group_id, i.kind, i.x, i.y
		FROM item i
		JOIN sofreh p ON p.id = i.sofreh_id
		WHERE p.deleted_at IS NULL`)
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
		if ti, ok := byID[gid]; ok {
			data.Tiles[ti][2] = data.Tiles[ti][2].(int) + 1
		}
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

// The all-sofrehs public page is visible only to Hadi (admin or his
// own sofreh), the sofreh he named, and tara_mas — his order
// 2026-12-23: «پابلیک رو به ما نشون بده فقط و اکانت tara_mas».
var publicPageViewers = map[string]bool{"hadi": true, "lllllllll": true, "tara_mas": true}

func canViewPublicPage(r *http.Request) bool {
	if hasAdminSession(readCookie(r, adminCookie)) {
		return true
	}
	return publicPageViewers[ownerSessionUsername(r)]
}

func ownerSessionUsername(r *http.Request) string {
	sid := sessionSofreh(readCookie(r, ownerCookie))
	if sid == nil {
		return ""
	}
	var username string
	err := sqldbRead.QueryRow(
		`SELECT COALESCE(username,'') FROM sofreh WHERE group_id = (SELECT group_id FROM sofreh WHERE id = ?) AND page = 0`,
		*sid).Scan(&username)
	if err != nil {
		return ""
	}
	return username
}

func handlePublicPage(w http.ResponseWriter, r *http.Request) {
	if !canViewPublicPage(r) {
		bad(w, "این صفحه فقط برای چند نفر بازه.", 403)
		return
	}
	if rateLimited(r, "public-page", 120, 60000) {
		bad(w, "کمی بعد دوباره امتحان کن.", 429)
		return
	}
	body, err := publicPageJSON()
	if err != nil {
		bad(w, "دریافت سفره‌ها ممکن نشد.", 500)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Type", "application/json")
	w.Write(body)
}
