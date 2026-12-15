package app

import (
	"database/sql"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
)

// Paid gifts, paid through Daramet (daramet.com/decomysofreh). Amounts
// in Toman, mirrored in catalog.ts PAID_ITEMS.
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
var paidItems = map[string]int64{
	"chocolate": 10000,
	"pinecone":  20000,
	"flowerpot": 30000,
}

func darametTokenSet() bool { return os.Getenv("DARAMET_API_TOKEN") != "" }

// paidVisibleFor: paid items show when the public toggle is on, or in
// admin test mode for the admin's own session only.
func paidVisibleFor(r *http.Request) bool {
	return paidItemsEnabled() || (paidAdminTestEnabled() && adminSignedIn(r))
}

// paidTestModeFor: the admin is testing while the public toggle is
// off. Placement then needs a real paid order like a guest's, instead
// of the usual admin bypass, so the whole payment flow is exercised.
func paidTestModeFor(r *http.Request) bool {
	return !paidItemsEnabled() && paidAdminTestEnabled() && adminSignedIn(r)
}

// darametPayURL carries the exact amount and order code as query
// params. Daramet does not document prefill params; if its page
// ignores them the guest still pastes the copied code by hand.
func darametPayURL(amount int64, code string) string {
	q := url.Values{"amount": {strconv.FormatInt(amount, 10)}, "message": {code}}
	return "https://daramet.com/decomysofreh?" + q.Encode()
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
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
	amount, paid := paidItems[kind]
	if !paidVisibleFor(r) {
		bad(w, "چیدنی‌های خاص فعلاً خاموشن.", 403)
		return
	}
	if !ok || !paid {
		bad(w, "این چیدنی پولی نیست.", 400)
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
	var status string
	err := sqldbRead.QueryRow("SELECT status FROM paid_order WHERE id=? AND token_hash=?",
		r.PathValue("id"), hashToken(token)).Scan(&status)
	if err != nil {
		bad(w, "سفارش پیدا نشد.", 404)
		return
	}
	if status == "verified" || status == "used" {
		writeJSON(w, 200, map[string]any{"ok": true, "status": status})
		return
	}
	if status == "rejected" {
		bad(w, "پرداخت تأیید نشد.", 402)
		return
	}
	if darametTokenSet() {
		// Instant check the moment the guest says they paid; the
		// reason lets the sofreh page show live status and retry fast.
		if ok, reason := verifyPaidOrderWithDarametDetailed(r.Context(), r.PathValue("id")); ok {
			writeJSON(w, 200, map[string]any{"ok": true, "status": "verified", "reason": reason, "checkedAt": nowMs()})
			return
		} else {
			_, _ = sqldb.Exec("UPDATE paid_order SET status='claimed', claimed_at=COALESCE(claimed_at,?) WHERE id=? AND status='pending'", nowMs(), r.PathValue("id"))
			writeJSON(w, 202, map[string]any{"ok": false, "status": "pending", "reason": reason, "retryAfterMs": 1200, "checkedAt": nowMs()})
			return
		}
	}
	_, _ = sqldb.Exec("UPDATE paid_order SET status='claimed', claimed_at=? WHERE id=? AND token_hash=? AND status='pending'",
		nowMs(), r.PathValue("id"), hashToken(token))
	writeJSON(w, 200, map[string]any{"ok": true, "status": "claimed"})
}

// consumePaidOrder validates and spends a claimed/verified order for a
// placement. Called inside placementMu after the item insert.
func consumePaidOrder(orderID, token, groupID, kind, guestHash, itemID string) bool {
	res, err := sqldb.Exec("UPDATE paid_order SET status='used', item_id=? WHERE id=? AND token_hash=? AND group_id=? AND kind=? AND guest_hash=? AND status IN ('claimed','verified') AND (? = 0 OR status='verified')",
		itemID, orderID, hashToken(token), groupID, kind, guestHash, boolInt(darametTokenSet()))
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n == 1
}

func paidOrderUsable(orderID, token, groupID, kind, guestHash string) bool {
	var n int
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM paid_order WHERE id=? AND token_hash=? AND group_id=? AND kind=? AND guest_hash=? AND status IN ('claimed','verified') AND (? = 0 OR status='verified')",
		orderID, hashToken(token), groupID, kind, guestHash, boolInt(darametTokenSet())).Scan(&n)
	return n == 1
}

// GET /api/admin/paid-orders: newest first, for matching against Daramet.
func handleAdminPaidOrders(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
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
	writeJSON(w, 200, map[string]any{"orders": orders, "darametTokenSet": darametTokenSet(), "enabled": paidItemsEnabled(), "adminTestEnabled": paidAdminTestEnabled(), "prices": paidItems, "stats": stats})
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
	writeJSON(w, 200, map[string]bool{"ok": true})
}
