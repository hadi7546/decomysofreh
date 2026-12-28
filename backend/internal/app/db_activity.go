package app

import (
	"sort"
	"strings"
)

// ── Hourly activity (Tehran) ───────────────────────────────────────

type HourlyCount struct {
	Hour int `json:"hour"`
	N    int `json:"n"`
}

type HourlyData struct {
	Hours []HourlyCount `json:"hours"`
	Top5  []HourlyCount `json:"top5"`
	Total int           `json:"total"`
}

func validHourScope(scope string) bool {
	switch scope {
	case "today", "yesterday", "week", "all":
		return true
	}
	return false
}

// hourScopeBounds: Tehran day bounds [from, to) in epoch ms; nil = open.
func hourScopeBounds(scope string) (from, to *int64) {
	todayStart := dayStart(nowMs())
	switch scope {
	case "today":
		return &todayStart, nil
	case "yesterday":
		y := todayStart - dayMs
		return &y, &todayStart
	case "week":
		w := todayStart - 6*dayMs
		return &w, nil
	default: // all
		return nil, nil
	}
}

const hourSQL = "CAST(((created_at + 12600000) % 86400000) / 3600000 AS INTEGER)"

// hourlyCounts: item counts (reported included) by Tehran hour within
// [from, to); only hours with items are returned.
func hourlyCounts(from, to *int64) []HourlyCount {
	var where []string
	var params []any
	if from != nil {
		where = append(where, "created_at >= ?")
		params = append(params, *from)
	}
	if to != nil {
		where = append(where, "created_at < ?")
		params = append(params, *to)
	}
	clause := ""
	if len(where) > 0 {
		clause = "WHERE " + strings.Join(where, " AND ")
	}
	rows, err := sqldbRead.Query("SELECT "+hourSQL+" AS hour, COUNT(*) AS n FROM item "+clause+" GROUP BY hour ORDER BY hour", params...)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := []HourlyCount{}
	for rows.Next() {
		var c HourlyCount
		if err := rows.Scan(&c.Hour, &c.N); err == nil {
			out = append(out, c)
		}
	}
	return out
}

// hourlyActivity: 24 zero-filled hours, top5 (n>0, n DESC, hour ASC), total.
func hourlyActivity(scope string) HourlyData {
	from, to := hourScopeBounds(scope)
	byHour := map[int]int{}
	for _, c := range hourlyCounts(from, to) {
		byHour[c.Hour] = c.N
	}
	hours := make([]HourlyCount, 24)
	total := 0
	for h := 0; h < 24; h++ {
		hours[h] = HourlyCount{Hour: h, N: byHour[h]}
		total += byHour[h]
	}
	top := []HourlyCount{}
	for _, c := range hours {
		if c.N > 0 {
			top = append(top, c)
		}
	}
	sort.Slice(top, func(i, j int) bool {
		if top[i].N != top[j].N {
			return top[i].N > top[j].N
		}
		return top[i].Hour < top[j].Hour
	})
	if len(top) > 5 {
		top = top[:5]
	}
	return HourlyData{Hours: hours, Top5: top, Total: total}
}

// hourItems: items placed in one Tehran hour within a scope, newest first.
func hourItems(scope string, hour int, limit, offset float64) (int, []AdminItem, error) {
	from, to := hourScopeBounds(scope)
	where := []string{"CAST(((i.created_at + 12600000) % 86400000) / 3600000 AS INTEGER) = ?"}
	params := []any{hour}
	if from != nil {
		where = append(where, "i.created_at >= ?")
		params = append(params, *from)
	}
	if to != nil {
		where = append(where, "i.created_at < ?")
		params = append(params, *to)
	}
	clause := "WHERE " + strings.Join(where, " AND ")
	var total int
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM item i "+clause, params...).Scan(&total)
	rows, err := sqldbRead.Query(`
		SELECT `+adminItemCols+`
		FROM item i JOIN sofreh s ON s.id = i.sofreh_id `+clause+`
		ORDER BY i.created_at DESC
		LIMIT ? OFFSET ?`, append(params, limit, offset)...)
	if err != nil {
		return total, nil, err
	}
	return total, scanAdminItems(rows), nil
}
