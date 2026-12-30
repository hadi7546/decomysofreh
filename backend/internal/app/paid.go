package app

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
)

// Paid gifts, paid through Daramet (daramet.com/decomysofreh). Amounts
// in Toman; the defaults below are mirrored in catalog.ts PAID_ITEMS and
// the admin can override them at runtime (handleAdminPaidPrices), stored
// in settings under paid_item_prices.
//
// Flow without a Daramet API token: the guest creates an order here,
// gets a short code, pays the exact amount on Daramet writing the code
// in the donation message, then presses «پرداخت کردم» which claims the
// order and unlocks placement. Claimed orders are listed in admin so
// Hadi can match them against Daramet and mark verified/rejected.
// When DARAMET_API_TOKEN is set on the server, verification is
// automatic via the Daramet Public API (daramet.go): claim checks
// Daramet live and a poller re-checks claimed orders every 5s. Without the token
// the claim step stays manual-honest and admin verifies by hand.
// Placeholder prices for the three newest paid items (beetroot,
// teaglass, tangerine) match existing tiers until Hadi sets theirs.
var defaultPaidItems = map[string]int64{
	"chocolate": 50000,
	"pinecone":  100000,
	"flowerpot": 75000,
	"beetroot":  50000,
	"teaglass":  75000,
	"tangerine": 50000,
}

// paidItemPrices: the defaults with the admin overrides on top. Always
// returns an entry for every paid kind.
func paidItemPrices() map[string]int64 {
	out := make(map[string]int64, len(defaultPaidItems))
	for k, v := range defaultPaidItems {
		out[k] = v
	}
	if raw := getSetting("paid_item_prices"); raw != nil {
		var saved map[string]int64
		if json.Unmarshal([]byte(*raw), &saved) == nil {
			for k, v := range saved {
				if _, ok := out[k]; ok && v > 0 {
					out[k] = v
				}
			}
		}
	}
	return out
}

// Snow effect: a paid owner extra (150,000 Toman, Hadi's price),
// bought from sofreh settings through the same Daramet order flow as
// paid items. It is not a placeable item: a verified snow order
// grants snow_paid chain-wide instead of unlocking a placement.
const catKind = "cat"
const catPrice int64 = 200000

const snowKind = "snow"
const snowPrice int64 = 150000

// Bundle: snow + cat together for 250,000 (instead of 350,000).
const bundleKind = "bundle"
const bundlePrice int64 = 250000

func darametTokenSet() bool { return os.Getenv("DARAMET_API_TOKEN") != "" }

// stalePaidOrder: an unverified order priced before the admin changed
// the price (or for a now-disabled item) must never verify at the old
// price from a cached page / saved localStorage order. Verified
// orders already paid stay usable.
func stalePaidOrder(kind string, amount int64) bool {
	if kind == catKind {
		return amount != catPrice
	}
	if kind == snowKind {
		return amount != snowPrice
	}
	if kind == bundleKind {
		return amount != bundlePrice
	}
	cur, paid := paidItemPrices()[kind]
	return !paid || amount != cur || !itemPlaceable(kind)
}

// applyVerifiedOrder runs the side effect of a verified order. Paid
// effects grant chain-wide and spend the order. Paid
// items stay 'verified' until placement consumes them.
func applyVerifiedOrder(orderID string) {
	var kind, sofrehID, status string
	if err := sqldbRead.QueryRow("SELECT kind, sofreh_id, status FROM paid_order WHERE id=?", orderID).Scan(&kind, &sofrehID, &status); err != nil {
		return
	}
	if status != "verified" || (kind != snowKind && kind != catKind && kind != bundleKind) {
		return
	}
	if kind == bundleKind {
		grantSnow(sofrehID)
		group := groupIDOf(sofrehID)
		if group == "" {
			group = sofrehID
		}
		if _, err := sqldb.Exec("UPDATE sofreh SET cat_paid=1, cat=1 WHERE group_id=? OR id=?", group, group); err != nil {
			return
		}
		boardCacheBust(group)
	} else if kind == catKind {
		group := groupIDOf(sofrehID)
		if group == "" {
			group = sofrehID
		}
		res, err := sqldb.Exec("UPDATE sofreh SET cat_paid=1, cat=1 WHERE group_id=? OR id=?", group, group)
		if err != nil {
			return
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return
		}
		boardCacheBust(group)
	} else {
		grantSnow(sofrehID)
	}
	_, _ = sqldb.Exec("UPDATE paid_order SET status='used' WHERE id=? AND status='verified'", orderID)
}

func expireStaleOrder(id string) {
	_, _ = sqldb.Exec("UPDATE paid_order SET status='expired' WHERE id=? AND status IN ('pending','claimed','manual_review')", id)
}

const staleOrderMsg = "قیمت یا وضعیت این چیدنی عوض شده؛ صفحه رو تازه کن و دوباره انتخابش کن."

// paidVisibleForSofreh: paid items show when the public toggle is
// on, or for the admin's own session. Turning the toggle off closes
// paid sales everywhere (Hadi, 2026-12-21, while Daramet is down) —
// no pilot-sofreh exception. An English sofreh never offers them
// (Hadi's order, 2026-12-18): the Daramet payment flow is
// Persian-only, so the whole paid section is off there regardless of
// the toggle or admin session. This also blocks new paid orders and
// guest paid placements server-side.
func paidVisibleForSofreh(r *http.Request, sofrehID string) bool {
	if s := getSofreh(sofrehID); s != nil && s.Language == "en" {
		return false
	}
	return adminSignedIn(r) || paidItemsEnabled()
}

// paidTestModeFor: the admin is testing while the public toggle is
// off. Placement then needs a real paid order like a guest's, instead
// of the usual admin bypass, so the whole payment flow is exercised.
func paidTestModeFor(r *http.Request) bool { return false }

// darametPayURL opens Daramet's documented webintent donate page with
// the exact amount (Toman) and the order code as the donation message.
// Format: https://daramet.com/{username}?webintent&donate={amount}&message=...
func darametPayURL(amount int64, code string) string {
	q := url.Values{"donate": {strconv.FormatInt(amount, 10)}, "message": {code}}
	return "https://daramet.com/decomysofreh?webintent&" + q.Encode()
}

type paidOrder struct {
	ID        string `json:"id"`
	Code      string `json:"code"`
	SofrehID  string `json:"sofrehId"`
	Kind      string `json:"kind"`
	Amount    int64  `json:"amount"`
	Status    string `json:"status"`
	CreatedAt int64  `json:"createdAt"`
	ClaimedAt *int64 `json:"claimedAt,omitempty"`
	ItemID    string `json:"itemId,omitempty"`
}

func scanPaidOrder(row interface{ Scan(...any) error }) (*paidOrder, error) {
	var o paidOrder
	var claimed sql.NullInt64
	var item sql.NullString
	err := row.Scan(&o.ID, &o.Code, &o.SofrehID, &o.Kind, &o.Amount, &o.Status, &o.CreatedAt, &claimed, &item)
	if err != nil {
		return nil, err
	}
	if claimed.Valid {
		o.ClaimedAt = &claimed.Int64
	}
	o.ItemID = item.String
	return &o, nil
}

const paidOrderCols = "id, code, sofreh_id, kind, amount, status, created_at, claimed_at, item_id"

// POST /api/sofreh/{id}/paid-order {kind}
func handlePaidOrderCreate(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "paid-order", 20, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	id := r.PathValue("id")
	sofreh := getSofreh(id)
	if sofreh == nil {
		bad(w, "این سفره پیدا نشد.", 404)
		return
	}
	body, _, ok := decodeJSONCapped(r, maxJSONBody)
	kind, _ := body["kind"].(string)
	amount, paid := paidItemPrices()[kind]
	if exp, ok := body["expectedAmount"].(float64); ok && paid && int64(exp) != amount {
		bad(w, staleOrderMsg, 409)
		return
	}
	if !paidVisibleForSofreh(r, id) {
		bad(w, "چیدنی‌های خاص فعلاً خاموشن.", 403)
		return
	}
	if !ok || !paid {
		bad(w, "این چیدنی پولی نیست.", 400)
		return
	}
	if !adminSignedIn(r) && !itemPlaceable(kind) {
		bad(w, "این چیدنی فعلاً خاموشه.", 403)
		return
	}
	guestIDVal, newGuest := guestID(r)
	guestHash := hashToken(guestIDVal)
	if !adminSignedIn(r) && guestItemInChain(groupIDOf(id), guestHash) {
		bad(w, duplicateGuest, 409)
		return
	}
	order := paidOrder{
		ID: newID(), Code: "YL-" + strings.ToUpper(newHex(3)),
		SofrehID: id, Kind: kind, Amount: amount, Status: "pending", CreatedAt: nowMs(),
	}
	token := newToken()
	_, err := sqldb.Exec("INSERT INTO paid_order (id, code, token_hash, sofreh_id, group_id, kind, amount, guest_hash, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
		order.ID, order.Code, hashToken(token), id, groupIDOf(id), kind, amount, guestHash, order.CreatedAt)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	if newGuest {
		setCookie(w, guestCookie, guestIDVal, guestMaxAge)
	}
	writeJSON(w, 200, map[string]any{
		"order": order, "token": token,
		"darametUrl": darametPayURL(amount, order.Code),
	})
}

// POST /api/paid-order/{id}/claim {token}: the guest says they paid.
// With a Daramet token this verifies against Daramet live and only a
// verified order unlocks (202 pending while not found yet, the
// frontend retries and the poller keeps checking). Without a token
// the order is claimed and admin verifies manually.
func handlePaidOrderClaim(w http.ResponseWriter, r *http.Request) {
	body, _, _ := decodeJSONCapped(r, maxJSONBody)
	token, _ := body["token"].(string)
	// The sofreh page also checks Daramet in the background (1.5s after
	// the order exists, then every 5s) with background=true. That check
	// may verify and unlock, but must never mark the order claimed:
	// "claimed" ("گفته پرداخت کرده") is only for a guest who pressed
	// the check button themselves.
	background, _ := body["background"].(bool)
	var status string
	err := sqldbRead.QueryRow("SELECT status FROM paid_order WHERE id=? AND token_hash=?",
		r.PathValue("id"), hashToken(token)).Scan(&status)
	if err != nil {
		bad(w, "سفارش پیدا نشد.", 404)
		return
	}
	if status == "verified" {
		applyVerifiedOrder(r.PathValue("id"))
		o, _ := scanGiftOrder(sqldbRead.QueryRow("SELECT "+giftOrderCols+" FROM paid_order WHERE id=?", r.PathValue("id")))
		writeJSON(w, 200, withGiftLink(map[string]any{"ok": true, "status": status}, o))
		return
	}
	if status == "used" {
		writeJSON(w, 200, map[string]any{"ok": true, "status": status})
		return
	}
	if status == "rejected" {
		bad(w, "پرداخت تأیید نشد.", 402)
		return
	}
	if status == "pending" || status == "claimed" {
		var kind string
		var amt int64
		if err := sqldbRead.QueryRow("SELECT kind, amount FROM paid_order WHERE id=?", r.PathValue("id")).Scan(&kind, &amt); err == nil && stalePaidOrder(kind, amt) {
			expireStaleOrder(r.PathValue("id"))
			bad(w, staleOrderMsg, 409)
			return
		}
	}
	if darametTokenSet() {
		// Instant check the moment the guest says they paid; the
		// reason lets the sofreh page show live status and retry fast.
		if ok, reason := verifyPaidOrderWithDarametDetailed(r.Context(), r.PathValue("id")); ok {
			applyVerifiedOrder(r.PathValue("id"))
			o, _ := scanGiftOrder(sqldbRead.QueryRow("SELECT "+giftOrderCols+" FROM paid_order WHERE id=?", r.PathValue("id")))
			writeJSON(w, 200, withGiftLink(map[string]any{"ok": true, "status": "verified", "reason": reason, "checkedAt": nowMs()}, o))
			return
		} else {
			if !background {
				_, _ = sqldb.Exec("UPDATE paid_order SET status='claimed', claimed_at=COALESCE(claimed_at,?) WHERE id=? AND status='pending'", nowMs(), r.PathValue("id"))
			}
			retryMs := 3000
			if reason == "rate_limited" || reason == "daramet_error" {
				retryMs = 6000
			}
			writeJSON(w, 202, map[string]any{"ok": false, "status": "pending", "reason": reason, "retryAfterMs": retryMs, "checkedAt": nowMs()})
			return
		}
	}
	if !background {
		_, _ = sqldb.Exec("UPDATE paid_order SET status='claimed', claimed_at=? WHERE id=? AND token_hash=? AND status='pending'",
			nowMs(), r.PathValue("id"), hashToken(token))
	}
	// Never unlock on the guest's word alone: without Daramet
	// verification the order stays claimed until admin verifies it.
	writeJSON(w, 202, map[string]any{"ok": false, "status": "pending", "reason": "manual_review", "retryAfterMs": 5000, "checkedAt": nowMs()})
}

// POST /api/paid-order/{id}/pay-click {token}: the guest pressed
// «پرداخت تو دارمت». Record the first click so the admin paid page
// can show who opened payment, even before the donation is verified.
func handlePaidOrderPayClick(w http.ResponseWriter, r *http.Request) {
	body, _, _ := decodeJSONCapped(r, maxJSONBody)
	token, _ := body["token"].(string)
	if token == "" {
		bad(w, "سفارش پیدا نشد.", 404)
		return
	}
	res, err := sqldb.Exec("UPDATE paid_order SET pay_clicked_at=COALESCE(pay_clicked_at, ?) WHERE id=? AND token_hash=?",
		nowMs(), r.PathValue("id"), hashToken(token))
	if err != nil {
		w.WriteHeader(500)
		return
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		bad(w, "سفارش پیدا نشد.", 404)
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// consumePaidOrder validates and spends a verified order for a
// placement. Called inside placementMu after the item insert.
func consumePaidOrder(orderID, token, groupID, kind, guestHash, itemID string) bool {
	// Plus gift orders redeem; donation orders keep the older 'used'.
	res, err := sqldb.Exec(`UPDATE paid_order SET
		status=CASE WHEN channel='plus' THEN 'redeemed' ELSE 'used' END,
		redeemed_at=CASE WHEN channel='plus' THEN ? ELSE redeemed_at END,
		item_id=? WHERE id=? AND token_hash=? AND group_id=? AND kind=? AND guest_hash=? AND status='verified'`,
		nowMs(), itemID, orderID, hashToken(token), groupID, kind, guestHash)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	if n == 1 {
		// Placed directly by the buyer: its gift link dies with it.
		_, _ = sqldb.Exec("UPDATE gift_link SET revoked_at=? WHERE order_id=? AND used_at IS NULL AND revoked_at IS NULL", nowMs(), orderID)
	}
	return n == 1
}

func paidOrderUsable(orderID, token, groupID, kind, guestHash string) bool {
	var n int
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM paid_order WHERE id=? AND token_hash=? AND group_id=? AND kind=? AND guest_hash=? AND status='verified'",
		orderID, hashToken(token), groupID, kind, guestHash).Scan(&n)
	return n == 1
}

// GET /api/admin/paid-orders: newest first, for matching against Daramet.
func handleAdminPaidOrders(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	view := r.URL.Query().Get("view")
	if view == "placements" {
		noStoreJSON(w, map[string]any{"placements": listPaidPlacements()})
		return
	}
	rows, err := sqldbRead.Query("SELECT " + paidOrderCols + " FROM paid_order ORDER BY created_at DESC LIMIT 200")
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer rows.Close()
	orders := []paidOrder{}
	for rows.Next() {
		o, err := scanPaidOrder(rows)
		if err == nil {
			orders = append(orders, *o)
		}
	}
	stats := map[string]any{}
	var total, claimed, verified, used, rejected int64
	var revenue int64
	_ = sqldbRead.QueryRow("SELECT COUNT(*), COALESCE(SUM(status='claimed'),0), COALESCE(SUM(status='verified'),0), COALESCE(SUM(status='used'),0), COALESCE(SUM(status='rejected'),0), COALESCE(SUM(CASE WHEN status IN ('verified','used') THEN amount ELSE 0 END),0) FROM paid_order").Scan(&total, &claimed, &verified, &used, &rejected, &revenue)
	stats["total"], stats["claimed"], stats["verified"], stats["used"], stats["rejected"], stats["revenue"] = total, claimed, verified, used, rejected, revenue
	data := map[string]any{"orders": orders, "darametTokenSet": darametTokenSet(), "enabled": paidItemsEnabled(), "adminTestEnabled": paidAdminTestEnabled(), "stats": stats, "snow": snowSales()}
	if view != "buyers" {
		activity, count, clicked, err := listPaidActivity(r)
		if err != nil {
			w.WriteHeader(500)
			return
		}
		data["activity"], data["activityTotal"], data["clicked"] = activity, count, clicked
	}
	if view != "payments" {
		data["placements"] = listPaidPlacements()
	}
	if view == "" {
		data["prices"] = paidItemPrices()
		data["gifts"] = listGiftLinks()
	}
	noStoreJSON(w, data)
}

// snowSales: the snow effect's own sales block for the admin paid
// page (Hadi: monitor snow sales in admin). Counts/revenue come from
// paid_order kind='snow'; a verified snow order is spent to 'used'
// by applyVerifiedOrder, so both statuses count as sold.
type snowOrder struct {
	ID         string  `json:"id"`
	Code       string  `json:"code"`
	Amount     int64   `json:"amount"`
	Status     string  `json:"status"`
	CreatedAt  int64   `json:"createdAt"`
	SofrehID   string  `json:"sofrehId"`
	SofrehName string  `json:"sofrehName"`
	Username   *string `json:"username"`
}

func snowSales() map[string]any {
	var total, pending, sold, rejected, active int64
	var revenue int64
	_ = sqldbRead.QueryRow(`SELECT COUNT(*),
		COALESCE(SUM(status IN ('pending','claimed','manual_review')),0),
		COALESCE(SUM(status IN ('verified','used')),0),
		COALESCE(SUM(status='rejected'),0),
		COALESCE(SUM(CASE WHEN status IN ('verified','used') THEN amount ELSE 0 END),0)
		FROM paid_order WHERE kind=?`, snowKind).Scan(&total, &pending, &sold, &rejected, &revenue)
	_ = sqldbRead.QueryRow(`SELECT COUNT(DISTINCT COALESCE(group_id, id)) FROM sofreh WHERE snow_paid=1 AND deleted_at IS NULL`).Scan(&active)
	orders := []snowOrder{}
	rows, err := sqldbRead.Query(`SELECT o.id, o.code, o.amount, o.status, o.created_at,
		COALESCE(r.id, s.id, o.sofreh_id), COALESCE(r.name, s.name, ''), COALESCE(r.username, s.username)
		FROM paid_order o
		LEFT JOIN sofreh s ON s.id = o.sofreh_id
		LEFT JOIN sofreh r ON r.id = s.group_id
		WHERE o.kind = ? ORDER BY o.created_at DESC LIMIT 50`, snowKind)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var o snowOrder
			var username sql.NullString
			if rows.Scan(&o.ID, &o.Code, &o.Amount, &o.Status, &o.CreatedAt, &o.SofrehID, &o.SofrehName, &username) != nil {
				continue
			}
			if username.Valid && username.String != "" {
				o.Username = &username.String
			}
			orders = append(orders, o)
		}
	}
	return map[string]any{
		"price": snowPrice, "total": total, "pending": pending, "sold": sold,
		"rejected": rejected, "revenue": revenue, "activeSofrehs": active, "orders": orders,
	}
}

// POST /api/admin/paid-orders {id, status: verified|rejected}
func handleAdminPaidOrderUpdate(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	body, _, _ := decodeJSONCapped(r, maxJSONBody)
	id, _ := body["id"].(string)
	status, _ := body["status"].(string)
	if status != "verified" && status != "rejected" {
		bad(w, "وضعیت نامعتبره.", 400)
		return
	}
	_, err := sqldb.Exec("UPDATE paid_order SET status=? WHERE id=? AND status IN ('pending','claimed','verified','rejected')", status, id)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	if status == "verified" {
		applyVerifiedOrder(id)
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// paidPlacement is one paid gift currently on a sofreh, for the admin
// paid page's sofreh and guest lists. Sofreh name/username come from the
// root sofreh of the chain (pages share it).
type paidPlacement struct {
	ItemID     string  `json:"itemId"`
	Kind       string  `json:"kind"`
	Guest      string  `json:"guest"`
	GuestKey   string  `json:"guestKey"`
	AdminItem  bool    `json:"adminItem"`
	Reported   bool    `json:"reported"`
	CreatedAt  int64   `json:"createdAt"`
	SofrehID   string  `json:"sofrehId"`
	SofrehName string  `json:"sofrehName"`
	Username   *string `json:"username"`
	Deleted    bool    `json:"deleted"`
	OrderCode  string  `json:"orderCode,omitempty"`
	Amount     *int64  `json:"amount,omitempty"`
	Gift       bool    `json:"gift"`
}

func listPaidPlacements() []paidPlacement {
	out := []paidPlacement{}
	rows, err := sqldbRead.Query(`SELECT i.id, i.kind, i.guest, COALESCE(i.guest_hash, ''), i.admin_item, i.reported, i.created_at,
		COALESCE(r.id, s.id), COALESCE(r.name, s.name), COALESCE(r.username, s.username), COALESCE(r.deleted_at, s.deleted_at),
		(SELECT o.code FROM paid_order o WHERE o.item_id = i.id LIMIT 1),
		(SELECT o.amount FROM paid_order o WHERE o.item_id = i.id LIMIT 1),
		CASE WHEN i.gift_id IS NOT NULL THEN 1 ELSE 0 END
		FROM item i JOIN sofreh s ON s.id = i.sofreh_id
		LEFT JOIN sofreh r ON r.id = s.group_id
		WHERE i.kind IN ('chocolate', 'flowerpot', 'pinecone') AND i.admin_item = 0
		ORDER BY i.created_at DESC LIMIT 1000`)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var p paidPlacement
		var admin, reported int
		var username, code sql.NullString
		var deleted, amount sql.NullInt64
		var gift int
		if rows.Scan(&p.ItemID, &p.Kind, &p.Guest, &p.GuestKey, &admin, &reported, &p.CreatedAt, &p.SofrehID, &p.SofrehName, &username, &deleted, &code, &amount, &gift) != nil {
			continue
		}
		p.AdminItem, p.Reported = admin != 0, reported != 0
		p.Gift = gift != 0
		if username.Valid && username.String != "" {
			u := username.String
			p.Username = &u
		}
		p.Deleted = deleted.Valid
		p.OrderCode = code.String
		if amount.Valid {
			a := amount.Int64
			p.Amount = &a
		}
		// Short opaque key so the UI can group one guest's placements
		// without exposing the stored guest hash.
		if p.GuestKey != "" {
			p.GuestKey = p.GuestKey[:min(12, len(p.GuestKey))]
		}
		out = append(out, p)
	}
	return out
}

// paidActivity is one paid order for the admin paid page: who it was,
// the name they wrote if we know it, which sofreh, what they chose,
// and whether they pressed the Daramet payment button.
type paidActivity struct {
	ID           string `json:"id"`
	Code         string `json:"code"`
	Kind         string `json:"kind"`
	Amount       int64  `json:"amount"`
	Status       string `json:"status"`
	CreatedAt    int64  `json:"createdAt"`
	PayClickedAt *int64 `json:"payClickedAt,omitempty"`
	Guest        string `json:"guest"`
	NameKnown    bool   `json:"nameKnown"`
	SofrehID     string `json:"sofrehId"`
	SofrehName   string `json:"sofrehName"`
	Placed       bool   `json:"placed"`
}

// The unpaged API remains available for older clients. Only text search
// needs to inspect guest names beyond the selected page.
func listPaidActivity(r *http.Request) ([]paidActivity, int, int, error) {
	params := r.URL.Query()
	out := []paidActivity{}
	condition, suffix := "1", ""
	var args []any
	var count, clickedCount, offset int
	letters := strings.NewReplacer("ي", "ی", "ك", "ک", "‌", " ")
	normalize := func(s string) string {
		return strings.ToLower(letters.Replace(normalizeDigits(s)))
	}
	q := ""
	labels := map[string]bool{}
	if params.Has("page") {
		page, _ := strconv.Atoi(params.Get("page"))
		offset = max(0, min(page, 10000000)) * 8
		switch params.Get("filter") {
		case "clicked":
			condition = "o.pay_clicked_at IS NOT NULL"
		case "paid":
			condition = "o.status IN ('verified','used')"
		case "placed":
			condition = "o.status='used' OR EXISTS (SELECT 1 FROM item i WHERE i.id=o.item_id)"
		case "pending":
			condition = "o.status IN ('pending','claimed')"
		case "failed":
			condition = "o.status IN ('expired','rejected','refunded')"
		}
		q = normalize(strings.TrimSpace(params.Get("q")))
		for _, k := range params["label"] {
			labels[k] = true
		}
		if err := sqldbRead.QueryRowContext(r.Context(), "SELECT count(*), count(o.pay_clicked_at) FROM paid_order o WHERE "+condition).Scan(&count, &clickedCount); err != nil {
			return nil, 0, 0, err
		}
		if q == "" {
			suffix = " LIMIT 8 OFFSET ?"
			args = []any{offset}
		} else {
			count = 0
			clickedCount = 0
		}
	}
	rows, err := sqldbRead.QueryContext(r.Context(), `SELECT o.id, o.code, o.kind, o.amount, o.status, o.created_at, o.pay_clicked_at,
		COALESCE(placed.guest, earlier.guest, ''),
		CASE WHEN placed.id IS NOT NULL THEN 1 ELSE 0 END,
		COALESCE(r.id, s.id, o.sofreh_id),
		COALESCE(r.name, s.name, '')
		FROM paid_order o
		LEFT JOIN sofreh s ON s.id = o.sofreh_id
		LEFT JOIN sofreh r ON r.id = s.group_id
		LEFT JOIN item placed ON placed.id = o.item_id
		LEFT JOIN item earlier ON earlier.id = (
			SELECT i.id FROM item i
			WHERE i.guest_hash = o.guest_hash AND i.guest <> '' AND i.admin_item = 0
			ORDER BY i.created_at DESC LIMIT 1
		)
		WHERE `+condition+` ORDER BY o.created_at DESC, o.id DESC`+suffix, args...)
	if err != nil {
		return nil, 0, 0, err
	}
	defer rows.Close()
	for rows.Next() {
		var a paidActivity
		var clicked sql.NullInt64
		var placed int
		if err := rows.Scan(&a.ID, &a.Code, &a.Kind, &a.Amount, &a.Status, &a.CreatedAt, &clicked, &a.Guest, &placed, &a.SofrehID, &a.SofrehName); err != nil {
			return nil, 0, 0, err
		}
		if clicked.Valid {
			v := clicked.Int64
			a.PayClickedAt = &v
		}
		a.Placed = placed != 0
		a.NameKnown = a.Guest != ""
		if q != "" {
			if !strings.Contains(normalize(a.Guest), q) && !strings.Contains(normalize(a.Code), q) && !strings.Contains(normalize(a.SofrehName), q) && !strings.Contains(strconv.FormatInt(int64(a.Amount), 10), q) && !labels[a.Kind] && !labels[a.Status] {
				continue
			}
			count++
			if clicked.Valid {
				clickedCount++
			}
			if count <= offset || len(out) >= 8 {
				continue
			}
		}
		out = append(out, a)
	}
	return out, count, clickedCount, rows.Err()
}

func handleOwnerSnowOrder(w http.ResponseWriter, r *http.Request) {
	handleEffectOrder(w, r, snowKind)
}

func handleOwnerCatOrder(w http.ResponseWriter, r *http.Request) {
	handleEffectOrder(w, r, catKind)
}

func handleOwnerBundleOrder(w http.ResponseWriter, r *http.Request) {
	handleEffectOrder(w, r, bundleKind)
}

func handleEffectOrder(w http.ResponseWriter, r *http.Request, kind string) {
	id := r.PathValue("id")
	sofreh := getSofreh(id)
	if sofreh == nil || !hasGroupSession(id, readCookie(r, ownerCookie)) {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 401, map[string]string{"error": "وارد نشده‌ای."})
		return
	}
	if rateLimited(r, "paid-order", 20, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	paid, enabled, price := sofreh.SnowPaid, sofreh.SnowEnabled, snowPrice
	if kind == catKind {
		paid, enabled, price = sofreh.CatPaid, sofreh.Cat, catPrice
	}
	if kind == bundleKind {
		paid, enabled, price = sofreh.SnowPaid && sofreh.CatPaid, sofreh.SnowEnabled && sofreh.Cat, bundlePrice
		if !paid && (sofreh.SnowPaid || sofreh.CatPaid) {
			bad(w, "یکی از آراستنی‌ها رو قبلاً خریدی؛ اون یکی رو جدا بخر.", 409)
			return
		}
	}
	if paid {
		writeJSON(w, 200, map[string]any{"ok": true, kind + "Paid": true, kind + "Enabled": enabled})
		return
	}
	// The paid toggle closes decoration sales too (snow/cat/bundle),
	// not just guest paid items (Hadi, 2026-12-21).
	if !paidItemsEnabled() && !adminSignedIn(r) {
		bad(w, "فروش آراستنی‌ها فعلاً بسته‌ست.", 403)
		return
	}
	if sofreh.Language == "en" {
		bad(w, "این آراستنی فعلاً برای سفره‌های فارسیه.", 403)
		return
	}
	order := paidOrder{
		ID: newID(), Code: "YL-" + strings.ToUpper(newHex(3)),
		SofrehID: id, Kind: kind, Amount: price, Status: "pending", CreatedAt: nowMs(),
	}
	token := newToken()
	guestHash := ""
	if v, _ := guestID(r); v != "" {
		guestHash = hashToken(v)
	}
	_, err := sqldb.Exec("INSERT INTO paid_order (id, code, token_hash, sofreh_id, group_id, kind, amount, guest_hash, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
		order.ID, order.Code, hashToken(token), id, groupIDOf(id), kind, price, guestHash, order.CreatedAt)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	writeJSON(w, 200, map[string]any{
		"order": order, "token": token,
		"darametUrl": darametPayURL(price, order.Code),
	})
}

// POST /api/sofreh/{id}/owner/snow {enabled}: toggle after purchase.
func handleOwnerSnow(w http.ResponseWriter, r *http.Request) {
	handleEffect(w, r, snowKind)
}

func handleOwnerCat(w http.ResponseWriter, r *http.Request) {
	handleEffect(w, r, catKind)
}

// POST /api/sofreh/{id}/owner/cat-position {position}: where the cat
// sits on the guest page; guests read it from the board payload.
func handleOwnerCatPosition(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	sofreh := getSofreh(id)
	if sofreh == nil || !hasGroupSession(id, readCookie(r, ownerCookie)) {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 401, map[string]string{"error": "وارد نشده‌ای."})
		return
	}
	if rateLimited(r, "owner-settings", 60, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	if !sofreh.CatPaid {
		bad(w, "این آراستنی در دسترس نیست.", 403)
		return
	}
	v, _, ok := readJSONValue(r, maxJSONBody)
	b, isObj := jsonObject(v)
	if !ok || !isObj {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	// Legacy corner picker: {position}.
	if position, isStr := b["position"].(string); isStr {
		if !validCatPosition(position) {
			bad(w, "درخواست نامعتبره.", 400)
			return
		}
		if !setCatPosition(id, position) {
			bad(w, "ثبت نشد، دوباره امتحان کن.", 500)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 200, map[string]any{"ok": true, "catPosition": position})
		return
	}
	// Owner preview picker: {movable, x?, y?} with x/y as percents.
	movable, isBool := b["movable"].(bool)
	if !isBool {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	var px, py *float64
	xv, hasX := b["x"].(float64)
	yv, hasY := b["y"].(float64)
	if hasX != hasY || (hasX && (xv < 0 || xv > 100 || yv < 0 || yv > 100)) {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	if hasX {
		px, py = &xv, &yv
	}
	if !setCatSettings(id, movable, px, py) {
		bad(w, "ثبت نشد، دوباره امتحان کن.", 500)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{"ok": true, "catMovable": movable, "catX": px, "catY": py})
}

func handleEffect(w http.ResponseWriter, r *http.Request, kind string) {
	id := r.PathValue("id")
	sofreh := getSofreh(id)
	if sofreh == nil || !hasGroupSession(id, readCookie(r, ownerCookie)) {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 401, map[string]string{"error": "وارد نشده‌ای."})
		return
	}
	if rateLimited(r, "owner-settings", 60, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	paid, save := sofreh.SnowPaid, setSnowEnabled
	if kind == catKind {
		paid, save = sofreh.CatPaid, setCat
	}
	if !paid {
		bad(w, "این آراستنی هنوز خریداری نشده.", 403)
		return
	}
	v, _, ok := readJSONValue(r, maxJSONBody)
	b, isObj := jsonObject(v)
	enabled, isBool := b["enabled"].(bool)
	if !ok || !isObj || !isBool {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	if !save(id, enabled) {
		bad(w, "ثبت نشد، دوباره امتحان کن.", 500)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{"ok": true, kind + "Paid": true, kind + "Enabled": enabled})
}
