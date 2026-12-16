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
	"strconv"
	"strings"
	"time"
)

// Daramet Public API (Postman collection Hadi supplied 2026-12-15):
//
//	POST https://daramet.com/api/v2/Donates/Search {"term": "..."}
//	Authorization: <token>
//
// Search matches refid or donate message, which is exactly our order
// code written in the donation message. Token comes only from the
// server env DARAMET_API_TOKEN, set by Hadi himself; never in chat.
// DARAMET_API_BASE_URL can override the host for tests/staging.
func darametBase() string {
	return strings.TrimRight(envOr("DARAMET_API_BASE_URL", "https://daramet.com"), "/")
}

var darametHTTP = &http.Client{Timeout: 6 * time.Second}

// darametSearchDonations returns raw donation objects matching term.
func darametSearchDonations(ctx context.Context, term string) ([]map[string]any, error) {
	token := os.Getenv("DARAMET_API_TOKEN")
	if token == "" {
		return nil, nil
	}
	body, _ := json.Marshal(map[string]string{"term": term})
	req, err := http.NewRequestWithContext(ctx, "POST", darametBase()+"/api/v2/Donates/Search", bytes.NewReader(body))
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
		log.Printf("daramet search: status %d", res.StatusCode)
		return nil, fmt.Errorf("daramet search status %d", res.StatusCode)
	}
	var v any
	if err := json.Unmarshal(raw, &v); err != nil {
		return nil, err
	}
	return collectDonations(v), nil
}

// collectDonations walks any JSON shape (array, {data:[...]}, nested)
// and returns objects that look like donations (have an amount field).
func collectDonations(v any) []map[string]any {
	var out []map[string]any
	var walk func(any)
	walk = func(x any) {
		switch t := x.(type) {
		case []any:
			for _, e := range t {
				walk(e)
			}
		case map[string]any:
			if _, ok := donationAmount(t); ok {
				out = append(out, t)
			}
			for _, e := range t {
				walk(e)
			}
		}
	}
	walk(v)
	return out
}

func donationAmount(m map[string]any) (int64, bool) {
	for _, k := range []string{"amount", "Amount", "price", "Price", "value", "Value", "donateAmount", "DonateAmount"} {
		switch n := m[k].(type) {
		case float64:
			return int64(n), true
		case string:
			s := strings.NewReplacer(",", "", "٬", "", " ", "").Replace(n)
			if i, err := strconv.ParseInt(s, 10, 64); err == nil {
				return i, true
			}
		}
	}
	return 0, false
}

func donationText(m map[string]any) string {
	var parts []string
	for _, k := range []string{"message", "Message", "description", "Description", "text", "Text", "comment", "Comment", "refid", "refId", "RefId"} {
		if s, ok := m[k].(string); ok {
			parts = append(parts, s)
		}
	}
	return strings.Join(parts, " ")
}

// donationMatches: code in message and amount exact. Daramet amounts
// may be Toman or Rial depending on endpoint version, accept both.
func donationMatches(m map[string]any, code string, amountToman int64) bool {
	if !strings.Contains(strings.ToUpper(donationText(m)), strings.ToUpper(code)) {
		return false
	}
	amt, ok := donationAmount(m)
	return ok && (amt == amountToman || amt == amountToman*10)
}

// verifyPaidOrderWithDaramet checks one order against Daramet and
// marks it verified on a match. Returns true when verified.
func verifyPaidOrderWithDaramet(ctx context.Context, orderID string) bool {
	ok, _ := verifyPaidOrderWithDarametDetailed(ctx, orderID)
	return ok
}

// Detailed variant for the claim endpoint, so the guest page can show
// exactly what happened the moment they press «پرداخت کردم»:
// verified, not_found (not in Daramet search yet), amount_mismatch
// (code found, wrong amount) or daramet_error.
func verifyPaidOrderWithDarametDetailed(ctx context.Context, orderID string) (bool, string) {
	if !darametTokenSet() {
		return false, "no_token"
	}
	var code string
	var amount int64
	var status string
	err := sqldbRead.QueryRow("SELECT code, amount, status FROM paid_order WHERE id=?", orderID).Scan(&code, &amount, &status)
	if err != nil {
		return false, "not_found"
	}
	if status == "verified" {
		return true, "verified"
	}
	if status != "pending" && status != "claimed" {
		return false, status
	}
	donations, err := darametSearchDonations(ctx, code)
	if err != nil {
		log.Printf("daramet verify %s: %v", code, err)
		return false, "daramet_error"
	}
	codeSeen := false
	for _, d := range donations {
		if donationMatches(d, code, amount) {
			_, _ = sqldb.Exec("UPDATE paid_order SET status='verified', claimed_at=COALESCE(claimed_at,?) WHERE id=? AND status IN ('pending','claimed')", nowMs(), orderID)
			return true, "verified"
		}
		if strings.Contains(strings.ToUpper(donationText(d)), strings.ToUpper(code)) {
			codeSeen = true
		}
	}
	if codeSeen {
		return false, "amount_mismatch"
	}
	return false, "not_found"
}

// startDarametPoller verifies claimed and still-pending orders every 5s so a
// payment unlocks even if the guest never pressed the check button. No-op without
// the token; admin manual verify/reject stays as fallback either way.
func startDarametPoller() {
	if !darametTokenSet() {
		return
	}
	go func() {
		for {
			queries := []struct {
				q     string
				since int64
			}{
				{"SELECT id FROM paid_order WHERE status='claimed' AND created_at > ? ORDER BY created_at DESC LIMIT 50", nowMs() - 24*60*60*1000},
				{"SELECT id FROM paid_order WHERE status='pending' AND created_at > ? ORDER BY created_at DESC LIMIT 40", nowMs() - 6*60*60*1000},
			}
			for _, item := range queries {
				rows, err := sqldbRead.Query(item.q, item.since)
				if err != nil {
					continue
				}
				var ids []string
				for rows.Next() {
					var id string
					if rows.Scan(&id) == nil {
						ids = append(ids, id)
					}
				}
				rows.Close()
				for _, id := range ids {
					verifyPaidOrderWithDaramet(context.Background(), id)
				}
			}
			time.Sleep(5 * time.Second)
		}
	}()
}
