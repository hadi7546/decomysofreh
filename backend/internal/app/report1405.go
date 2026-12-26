package app

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

type reportSection struct {
	Title string       `json:"title"`
	Body  []string     `json:"body"`
	Chart [][2]float64 `json:"chart,omitempty"`
}

type reportLive struct {
	TotalSofrehs            int      `json:"totalSofrehs"`
	TotalItems              int      `json:"totalItems"`
	SofrehsToday            int      `json:"sofrehsToday"`
	ItemsToday              int      `json:"itemsToday"`
	SofrehsLastHour         int      `json:"sofrehsLastHour"`
	ItemsLastHour           int      `json:"itemsLastHour"`
	SofrehsYesterday        int      `json:"sofrehsYesterday"`
	YesterdayWithItemsToday int      `json:"yesterdayWithItemsToday"`
	Series                  [][2]int `json:"series"`
}

func handleReport1405(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	if !hasAdminSession(readCookie(r, adminCookie)) && ownerSessionUsername(r) != "hadi" {
		bad(w, "این گزارش خصوصیه.", http.StatusForbidden)
		return
	}
	sections := []reportSection{}
	data, err := os.ReadFile(filepath.Join(dataDir, "report-1405.json"))
	if err == nil {
		err = json.Unmarshal(data, &sections)
	}
	if (err != nil && !errors.Is(err, os.ErrNotExist)) || sections == nil {
		bad(w, "خواندن گزارش ممکن نشد.", 500)
		return
	}
	live, err := loadReportLive(nowMs())
	if err != nil {
		bad(w, "دریافت آمار ممکن نشد.", 500)
		return
	}
	writeJSON(w, 200, map[string]any{"live": live, "sections": sections})
}

func loadReportLive(now int64) (reportLive, error) {
	today := dayStart(now)
	hour := now - time.Hour.Milliseconds()
	live := reportLive{Series: [][2]int{}}
	// Group continuation pages together, keeping legacy rows without a group separate.
	rows, err := sqldbRead.Query(`
 WITH logical AS (
   SELECT MIN(s.created_at) AS created, MAX(active.sofreh_id IS NOT NULL) AS received
   FROM sofreh s LEFT JOIN (
     SELECT DISTINCT sofreh_id FROM item WHERE created_at BETWEEN ? AND ?
   ) active ON active.sofreh_id = s.id
   WHERE s.created_at <= ?
   GROUP BY s.group_id, CASE WHEN s.group_id IS NULL THEN s.id END
 )
 SELECT (created + ?) / ? AS day, COUNT(*), SUM(created >= ?), SUM(received)
 FROM logical GROUP BY day`, today, now, now, tehranOffsetMs, dayMs, hour)
	if err != nil {
		return live, err
	}
	defer rows.Close()
	daily := make(map[int64]int)
	for rows.Next() {
		var day int64
		var count, recent, received int
		if err := rows.Scan(&day, &count, &recent, &received); err != nil {
			return live, err
		}
		daily[day] = count
		live.TotalSofrehs += count
		live.SofrehsLastHour += recent
		if day == dayIndex(today)-1 {
			live.SofrehsYesterday = count
			live.YesterdayWithItemsToday = received
		}
	}
	if err := rows.Err(); err != nil {
		return live, err
	}
	live.SofrehsToday = daily[dayIndex(today)]
	// Earlier creations contribute to the first cumulative point.
	first := dayIndex(time.Date(2026, 12, 9, 0, 0, 0, 0, time.UTC).UnixMilli())
	cumulative := 0
	for day, count := range daily {
		if day < first {
			cumulative += count
		}
	}
	for day := first; day <= dayIndex(today) && day <= first+22; day++ {
		cumulative += daily[day]
		live.Series = append(live.Series, [2]int{9 + int(day-first), cumulative})
	}
	err = sqldbRead.QueryRow(`
 SELECT (SELECT COUNT(*) FROM item WHERE created_at <= ?),
        (SELECT COUNT(*) FROM item WHERE created_at BETWEEN ? AND ?),
        (SELECT COUNT(*) FROM item WHERE created_at BETWEEN ? AND ?)`,
		now, today, now, hour, now).Scan(&live.TotalItems, &live.ItemsToday, &live.ItemsLastHour)
	return live, err
}
