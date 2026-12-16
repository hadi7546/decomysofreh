package app

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
)

// Admin "دونیت‌ها" tab: Daramet donations with their messages, read live
// from the Daramet Public API, POST /api/v2/Donates/All {page}
// ("همه دونیت‌های دریافتی ... از جدیدترین به قدیمی‌ترین؛ ۱۰ مورد در هر صفحه").
// Each item: {donator: {donator_name, daramet_username} | "guest name",
// donator_data: {id, message, amount, timestamp}}.
// Nothing is stored; the token stays server-side (DARAMET_API_TOKEN).

type donationRow struct {
	ID        string `json:"id"`
	Donator   string `json:"donator"`
	Username  string `json:"username,omitempty"`
	Message   string `json:"message"`
	Amount    int64  `json:"amount"`
	Timestamp int64  `json:"timestamp"` // unix seconds
	OrderCode string `json:"orderCode,omitempty"`
	OrderKind string `json:"orderKind,omitempty"`
	OrderStat string `json:"orderStatus,omitempty"`
}

var orderCodeRe = regexp.MustCompile(`(?i)YL-[0-9A-F]{6}`)

func darametAllDonations(ctx context.Context, page int) ([]donationRow, error) {
	token := os.Getenv("DARAMET_API_TOKEN")
	if token == "" {
		return nil, fmt.Errorf("no token")
	}
	body, _ := json.Marshal(map[string]int{"page": page})
	req, err := http.NewRequestWithContext(ctx, "POST", darametBase()+"/api/v2/Donates/All", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	res, err := darametHTTP.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 2<<20))
	if err != nil {
		return nil, err
	}
	if res.StatusCode != 200 {
		log.Printf("daramet all: status %d", res.StatusCode)
		return nil, fmt.Errorf("daramet status %d", res.StatusCode)
	}
	var v any
	if err := json.Unmarshal(raw, &v); err != nil {
		return nil, err
	}
	return parseDonationList(v), nil
}

func numField(m map[string]any, keys ...string) (int64, bool) {
	for _, k := range keys {
		switch n := m[k].(type) {
		case float64:
			return int64(n), true
		case string:
			if i, err := strconv.ParseInt(strings.TrimSpace(n), 10, 64); err == nil {
				return i, true
			}
		}
	}
	return 0, false
}

func strField(m map[string]any, keys ...string) string {
	for _, k := range keys {
		if s, ok := m[k].(string); ok {
			return s
		}
	}
	return ""
}

func parseDonationList(v any) []donationRow {
	out := []donationRow{}
	var list []any
	switch t := v.(type) {
	case []any:
		list = t
	case map[string]any:
		for _, k := range []string{"data", "donates", "result", "items"} {
			if a, ok := t[k].([]any); ok {
				list = a
				break
			}
		}
	}
	for _, e := range list {
		m, ok := e.(map[string]any)
		if !ok {
			continue
		}
		var d donationRow
		inner := m
		if dd, ok := m["donator_data"].(map[string]any); ok {
			inner = dd
		}
		switch dn := m["donator"].(type) {
		case string:
			d.Donator = dn
		case map[string]any:
			d.Donator = strField(dn, "donator_name", "name")
			if u := dn["daramet_username"]; u != nil {
				if s, ok := u.(string); ok {
					d.Username = s
				}
			}
		}
		if d.Donator == "" {
			d.Donator = strField(m, "donator_name", "name")
		}
		if d.Donator == "" || d.Donator == "unknown" {
			d.Donator = "ناشناس"
		}
		d.Message = strField(inner, "message", "Message")
		d.Amount, _ = numField(inner, "amount", "Amount")
		d.Timestamp, _ = numField(inner, "timestamp", "Timestamp")
		if id, ok := numField(inner, "id"); ok {
			d.ID = strconv.FormatInt(id, 10)
		} else {
			d.ID = strField(inner, "id")
		}
		if code := orderCodeRe.FindString(d.Message); code != "" {
			d.OrderCode = strings.ToUpper(code)
		}
		out = append(out, d)
	}
	return out
}

// GET /api/admin/donations?page=N
func handleAdminDonations(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	page, _ := strconv.Atoi(r.URL.Query().Get("page"))
	if page < 1 {
		page = 1
	}
	if !darametTokenSet() {
		writeJSON(w, 200, map[string]any{"tokenSet": false, "page": page, "donations": []donationRow{}})
		return
	}
	rows, err := darametAllDonations(r.Context(), page)
	if err != nil {
		writeJSON(w, 200, map[string]any{"tokenSet": true, "page": page, "donations": []donationRow{}, "error": "دارمت الان جواب نمی‌ده."})
		return
	}
	for i := range rows {
		if rows[i].OrderCode == "" {
			continue
		}
		var kind, status string
		if sqldbRead.QueryRow("SELECT kind, status FROM paid_order WHERE code=?", rows[i].OrderCode).Scan(&kind, &status) == nil {
			rows[i].OrderKind, rows[i].OrderStat = kind, status
		}
	}
	writeJSON(w, 200, map[string]any{"tokenSet": true, "page": page, "donations": rows, "hasMore": len(rows) >= 10})
}
