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
	"sync"
	"time"
	"unicode"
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

// Daramet caps API traffic at 30 requests/minute and warned us
// (2026-12-17) that the poller was hammering it: every 5s it searched
// once per open order plus a 5-page recent scan. Every Daramet call
// now goes through one global gate: serialized (no parallel calls),
// at most 25/minute, with exponential backoff on 429.
const darametMinInterval = 2400 * time.Millisecond // 25/min, under the 30/min cap

type darametGate struct {
	mu           sync.Mutex
	last         time.Time
	backoffUntil time.Time
	backoff      time.Duration
	now          func() time.Time
	sleep        func(time.Duration)
}

var darametAPIGate = &darametGate{now: time.Now, sleep: time.Sleep}

var errDarametRateLimited = fmt.Errorf("daramet rate limited, backing off")

// acquire blocks until the next call may go out, or fails fast when the
// wait would outlast a short budget so callers never queue up behind
// the gate and burst later.
func (g *darametGate) acquire(ctx context.Context) error {
	g.mu.Lock()
	defer g.mu.Unlock()
	now := g.now()
	earliest := g.last.Add(darametMinInterval)
	if g.backoffUntil.After(earliest) {
		earliest = g.backoffUntil
	}
	if wait := earliest.Sub(now); wait > 0 {
		if wait > 10*time.Second {
			return errDarametRateLimited
		}
		if deadline, ok := ctx.Deadline(); ok && now.Add(wait).After(deadline) {
			return errDarametRateLimited
		}
		g.sleep(wait)
		now = g.now()
	}
	g.last = now
	return nil
}

func (g *darametGate) noteStatus(status int, retryAfter time.Duration) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if status == 429 {
		if g.backoff == 0 {
			g.backoff = 30 * time.Second
		} else {
			g.backoff *= 2
		}
		if g.backoff > 5*time.Minute {
			g.backoff = 5 * time.Minute
		}
		wait := g.backoff
		if retryAfter > wait {
			wait = retryAfter
		}
		g.backoffUntil = g.now().Add(wait)
		log.Printf("daramet 429: backing off %s", wait)
		return
	}
	if status >= 200 && status < 300 {
		g.backoff = 0
		g.backoffUntil = time.Time{}
	}
}

// darametDo is the only way out to the Daramet API.
func darametDo(req *http.Request) (*http.Response, error) {
	if err := darametAPIGate.acquire(req.Context()); err != nil {
		return nil, err
	}
	res, err := darametHTTP.Do(req)
	if err != nil {
		return nil, err
	}
	var retryAfter time.Duration
	if v := res.Header.Get("Retry-After"); v != "" {
		if secs, err := strconv.Atoi(v); err == nil {
			retryAfter = time.Duration(secs) * time.Second
		}
	}
	darametAPIGate.noteStatus(res.StatusCode, retryAfter)
	return res, nil
}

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
	res, err := darametDo(req)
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

// normalizeDigits folds Persian (۰-۹) and Arabic-Indic (٠-٩) digits to
// ASCII so a code or amount typed with a Persian keyboard still matches.
func normalizeDigits(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r >= '۰' && r <= '۹':
			b.WriteRune('0' + r - '۰')
		case r >= '٠' && r <= '٩':
			b.WriteRune('0' + r - '٠')
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

// normalizeCodeText reduces text to the letters and digits that carry the
// order code: uppercased, Persian/Arabic digits folded, and every space,
// ZWNJ, hyphen or other punctuation dropped. "سلام yl - abc۱۲۳ ممنون" and
// "YL-ABC123" then compare equal on the code part, wherever it sits.
func normalizeCodeText(s string) string {
	var b strings.Builder
	for _, r := range normalizeDigits(s) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(unicode.ToUpper(r))
		}
	}
	return b.String()
}

// donationCodeInText reports whether the order code appears anywhere in
// the donation text, in any casing or spacing, with other text around it.
func donationCodeInText(text, code string) bool {
	c := normalizeCodeText(code)
	return c != "" && strings.Contains(normalizeCodeText(text), c)
}

var normalizedOrderCodeRe = regexp.MustCompile(`YL[0-9A-F]{6}`)

// extractOrderCode pulls a YL-XXXXXX code out of a donation message even
// when it was typed lowercase, spaced out or with Persian digits.
func extractOrderCode(message string) string {
	if m := normalizedOrderCodeRe.FindString(normalizeCodeText(message)); m != "" {
		return "YL-" + m[2:]
	}
	return ""
}

func donationAmount(m map[string]any) (int64, bool) {
	for _, k := range []string{"amount", "Amount", "price", "Price", "value", "Value", "donateAmount", "DonateAmount"} {
		switch n := m[k].(type) {
		case float64:
			return int64(n), true
		case int:
			return int64(n), true
		case int64:
			return n, true
		case string:
			// Keep digits only: drops thousand separators, spaces, ZWNJ
			// and a trailing «تومان»/«ریال» if Daramet ever sends one.
			var digits strings.Builder
			for _, r := range normalizeDigits(n) {
				if r >= '0' && r <= '9' {
					digits.WriteRune(r)
				}
			}
			if digits.Len() > 0 {
				if i, err := strconv.ParseInt(digits.String(), 10, 64); err == nil {
					return i, true
				}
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

// amountExact: Daramet amounts may be Toman or Rial depending on
// endpoint version, accept both, but never a different amount.
func amountExact(amt, amountToman int64) bool {
	return amt == amountToman || amt == amountToman*10
}

// donationMatches: code anywhere in the message (any casing, spacing or
// surrounding text, see donationCodeInText) and amount exact.
func donationMatches(m map[string]any, code string, amountToman int64) bool {
	if !donationCodeInText(donationText(m), code) {
		return false
	}
	amt, ok := donationAmount(m)
	return ok && amountExact(amt, amountToman)
}

// Recent donations fallback: Daramet Search may not return a donation
// whose message is the code plus other text, or typed lowercase, spaced
// or with Persian digits, so a search miss also scans the newest
// donations (Donates/All, 10 per page) and matches locally. The scan is
// cached for a minute and shared, so the poller does not hammer Daramet
// once per pending order.
var (
	recentDonationsMu    sync.Mutex
	recentDonationsCache []donationRow
	recentDonationsBase  string
	recentDonationsAt    time.Time
)

func darametRecentDonations(ctx context.Context) ([]donationRow, error) {
	recentDonationsMu.Lock()
	defer recentDonationsMu.Unlock()
	if recentDonationsCache != nil && recentDonationsBase == darametBase() &&
		time.Since(recentDonationsAt) < 60*time.Second {
		return recentDonationsCache, nil
	}
	var rows []donationRow
	for page := 1; page <= 5; page++ {
		batch, err := darametAllDonations(ctx, page)
		if err != nil {
			return nil, err
		}
		rows = append(rows, batch...)
		if len(batch) < 10 {
			break
		}
	}
	recentDonationsCache, recentDonationsBase, recentDonationsAt = rows, darametBase(), time.Now()
	return rows, nil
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
	var code string
	var amount int64
	var status string
	var channel string
	var kind string
	err := sqldbRead.QueryRow("SELECT code, amount, status, COALESCE(channel,'donation'), kind FROM paid_order WHERE id=?", orderID).Scan(&code, &amount, &status, &channel, &kind)
	if err == nil && (status == "pending" || status == "claimed" || status == "manual_review") && stalePaidOrder(kind, amount) {
		expireStaleOrder(orderID)
		return false, "stale_price"
	}
	if err == nil && channel == "plus" {
		if tryVerifyGiftOrder(ctx, orderID) {
			return true, "verified"
		}
		return false, "manual_review"
	}
	if err != nil {
		return false, "not_found"
	}
	if !darametTokenSet() {
		return false, "no_token"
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
	markVerified := func() (bool, string) {
		_, _ = sqldb.Exec("UPDATE paid_order SET status='verified', claimed_at=COALESCE(claimed_at,?) WHERE id=? AND status IN ('pending','claimed')", nowMs(), orderID)
		return true, "verified"
	}
	codeSeen := false
	for _, d := range donations {
		if donationMatches(d, code, amount) {
			return markVerified()
		}
		if donationCodeInText(donationText(d), code) {
			codeSeen = true
		}
	}
	// Search came up empty or amount-only: the code may sit inside a
	// longer message, or be typed in a form search does not match.
	// Scan recent donations and match the code locally, any way it was
	// written. A scan error does not undo the search result.
	if rows, err := darametRecentDonations(ctx); err == nil {
		for _, row := range rows {
			if !donationCodeInText(row.Message, code) {
				continue
			}
			if amountExact(row.Amount, amount) {
				return markVerified()
			}
			codeSeen = true
		}
	} else {
		log.Printf("daramet recent scan %s: %v", code, err)
	}
	if codeSeen {
		return false, "amount_mismatch"
	}
	return false, "not_found"
}

// startDarametPoller verifies claimed and still-pending orders every 30s so a
// payment unlocks even if the guest never pressed the check button. No-op without
// the token; admin manual verify/reject stays as fallback either way.
func startDarametPoller() {
	// Runs even without the Daramet token: imported Plus sales match
	// gift orders locally. Donation verification itself no-ops
	// without the token (verifyPaidOrderWithDarametDetailed).
	go func() {
		for {
			queries := []struct {
				q     string
				since int64
			}{
				{"SELECT id FROM paid_order WHERE status='claimed' AND created_at > ? ORDER BY created_at DESC LIMIT 50", nowMs() - 24*60*60*1000},
				{"SELECT id FROM paid_order WHERE status='pending' AND created_at > ? ORDER BY created_at DESC LIMIT 40", nowMs() - 6*60*60*1000},
			}
			matchOpenGiftOrders(context.Background())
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
			time.Sleep(30 * time.Second)
		}
	}()
}
