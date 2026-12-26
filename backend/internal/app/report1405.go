package app

import (
	"bytes"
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

type reportEvent struct {
	Date  string `json:"date"`
	Title string `json:"title"`
	Body  string `json:"body"`
	Tag   string `json:"tag,omitempty"`
}

type reportContent struct {
	Sections []reportSection `json:"sections"`
	Timeline []reportEvent   `json:"timeline"`
}

type reportLive struct {
	TotalSofrehs            int        `json:"totalSofrehs"`
	TotalItems              int        `json:"totalItems"`
	SofrehsToday            int        `json:"sofrehsToday"`
	ItemsToday              int        `json:"itemsToday"`
	SofrehsLastHour         int        `json:"sofrehsLastHour"`
	ItemsLastHour           int        `json:"itemsLastHour"`
	SofrehsYesterday        int        `json:"sofrehsYesterday"`
	YesterdayWithItemsToday int        `json:"yesterdayWithItemsToday"`
	Series                  [][2]int64 `json:"series"`
}

func handleReport1405(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	if !hasAdminSession(readCookie(r, adminCookie)) && ownerSessionUsername(r) != "hadi" {
		bad(w, "این گزارش خصوصیه.", http.StatusForbidden)
		return
	}
	content := reportContent{Sections: []reportSection{}, Timeline: []reportEvent{}}
	data, err := os.ReadFile(filepath.Join(dataDir, "report-1405.json"))
	if err == nil {
		data = bytes.TrimSpace(data)
		if bytes.HasPrefix(data, []byte("{")) {
			err = json.Unmarshal(data, &content)
		} else {
			err = json.Unmarshal(data, &content.Sections)
		}
	}
	if (err != nil && !errors.Is(err, os.ErrNotExist)) || content.Sections == nil || content.Timeline == nil {
		bad(w, "خواندن گزارش ممکن نشد.", 500)
		return
	}
	for _, event := range content.Timeline {
		if _, err := time.Parse(time.DateOnly, event.Date); err != nil {
			bad(w, "تاریخ رویداد معتبر نیست.", 500)
			return
		}
	}
	live, err := loadReportLive(nowMs())
	if err != nil {
		bad(w, "دریافت آمار ممکن نشد.", 500)
		return
	}
	writeJSON(w, 200, map[string]any{"live": live, "sections": content.Sections, "timeline": content.Timeline})
}

func loadReportLive(now int64) (reportLive, error) {
	today := dayStart(now)
	hourMs := time.Hour.Milliseconds()
	hour := now - hourMs
	live := reportLive{Series: [][2]int64{}}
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
 SELECT (created + ?) / ? AS bucket, COUNT(*), SUM(created >= ?), SUM(received)
 FROM logical GROUP BY bucket`, today, now, now, tehranOffsetMs, hourMs, hour)
	if err != nil {
		return live, err
	}
	defer rows.Close()
	first := dayStart(time.Date(2026, 12, 9, 0, 0, 0, 0, time.UTC).UnixMilli())
	hourly := make(map[int64]int64)
	var cumulative int64
	for rows.Next() {
		var bucket int64
		var count, recent, received int
		if err := rows.Scan(&bucket, &count, &recent, &received); err != nil {
			return live, err
		}
		start := bucket*hourMs - tehranOffsetMs
		if start < first {
			cumulative += int64(count)
		} else {
			hourly[start] = int64(count)
		}
		live.TotalSofrehs += count
		live.SofrehsLastHour += recent
		if start >= today {
			live.SofrehsToday += count
		} else if start >= today-dayMs {
			live.SofrehsYesterday += count
			live.YesterdayWithItemsToday += received
		}
	}
	if err := rows.Err(); err != nil {
		return live, err
	}
	// Include empty hours and cap the current hour at the request time.
	for start := first; start <= now; start += hourMs {
		cumulative += hourly[start]
		live.Series = append(live.Series, [2]int64{min(start+hourMs-1, now), cumulative})
	}
	err = sqldbRead.QueryRow(`
 SELECT (SELECT COUNT(*) FROM item WHERE created_at <= ?),
        (SELECT COUNT(*) FROM item WHERE created_at BETWEEN ? AND ?),
        (SELECT COUNT(*) FROM item WHERE created_at BETWEEN ? AND ?)`,
		now, today, now, hour, now).Scan(&live.TotalItems, &live.ItemsToday, &live.ItemsLastHour)
	return live, err
}
