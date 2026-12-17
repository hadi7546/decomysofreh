package app

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"net/http"
	"strings"
)

// Gift orders: Daramet Plus is the shop, this site is where the gift
// is placed with its letter. A gift order is a paid_order row with
// channel='plus'. The guest creates it here, buys the item's Plus
// product on Daramet (productUrl configured per item in admin
// چیدنی‌ها; empty means not sellable via Plus yet), returns and
// claims with the purchase reference and/or buyer email.
//
// Verification, in order:
//  1. an admin-imported Plus sale matching by daramet_ref, or by
//     buyer email + kind, amount at or above the item price floor;
//  2. the Daramet donations API: amount at or above the floor and
//     the order code visible in the text (any status), or the
//     purchase ref / product id visible (claimed orders only, so a
//     stranger's purchase of the same product cannot unlock a
//     pending order nobody claimed);
//  3. otherwise manual_review for Hadi in the admin paid page.
//
// The Daramet delivery link/file alone never unlocks anything: only
// a verified gift order redeems, atomically, inside the placement
// transaction (consumePaidOrder), exactly once.
//
// States: pending, claimed, verified, redeemed, expired, rejected,
// refunded, manual_review. (Donation orders keep their older
// pending/claimed/verified/used/rejected vocabulary.)

const giftOrderTTLms = 7 * 24 * 60 * 60 * 1000

type giftOrder struct {
	ID             string `json:"id"`
	Code           string `json:"code"`
	SofrehID       string `json:"sofrehId"`
	Kind           string `json:"kind"`
	Amount         int64  `json:"amount"`
	Status         string `json:"status"`
	Channel        string `json:"channel"`
	ProductID      string `json:"productId,omitempty"`
	DarametRef     string `json:"darametRef,omitempty"`
	CreatedAt      int64  `json:"createdAt"`
	ExpiresAt      *int64 `json:"expiresAt,omitempty"`
	ClaimedAt      *int64 `json:"claimedAt,omitempty"`
	RedeemedAt     *int64 `json:"redeemedAt,omitempty"`
	ItemID         string `json:"itemId,omitempty"`
	guestHash      string
	payClickedAt   *int64
	buyerEmailHash string
	idempotencyKey string
}

const giftOrderCols = `id, code, sofreh_id, kind, amount, status, COALESCE(channel,'donation'),
	COALESCE(daramet_product_id,''), COALESCE(daramet_ref,''), created_at, expires_at,
	claimed_at, redeemed_at, COALESCE(item_id,''), guest_hash, pay_clicked_at,
	COALESCE(buyer_email_hash,''), COALESCE(idempotency_key,'')`

func scanGiftOrder(row interface{ Scan(...any) error }) (*giftOrder, error) {
	var o giftOrder
	var expires, claimed, redeemed, payClicked sql.NullInt64
	err := row.Scan(&o.ID, &o.Code, &o.SofrehID, &o.Kind, &o.Amount, &o.Status, &o.Channel,
		&o.ProductID, &o.DarametRef, &o.CreatedAt, &expires, &claimed, &redeemed,
		&o.ItemID, &o.guestHash, &payClicked, &o.buyerEmailHash, &o.idempotencyKey)
	if err != nil {
		return nil, err
	}
	if expires.Valid {
		o.ExpiresAt = &expires.Int64
	}
	if claimed.Valid {
		o.ClaimedAt = &claimed.Int64
	}
	if redeemed.Valid {
		o.RedeemedAt = &redeemed.Int64
	}
	if payClicked.Valid {
		o.payClickedAt = &payClicked.Int64
	}
	return &o, nil
}

func getGiftOrder(id string) *giftOrder {
	o, err := scanGiftOrder(sqldbRead.QueryRow("SELECT "+giftOrderCols+" FROM paid_order WHERE id=? AND channel='plus'", id))
	if err != nil {
		return nil
	}
	return o
}

// expireGiftOrders lazily closes unpaid gift orders past their
// payment window. Verified orders never expire here: the guest paid,
// placing the gift must stay possible.
func expireGiftOrders() {
	_, _ = sqldb.Exec(`UPDATE paid_order SET status='expired'
		WHERE channel='plus' AND status IN ('pending','claimed','manual_review')
		AND expires_at IS NOT NULL AND expires_at < ?`, nowMs())
}

func emailHash(email string) string {
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" {
		return ""
	}
	sum := sha256.Sum256([]byte(email))
	return hex.EncodeToString(sum[:])
}

func giftOrderToken(r *http.Request, body map[string]any) string {
	if t := r.Header.Get("X-Order-Token"); t != "" {
		return t
	}
	if body != nil {
		if t, _ := body["token"].(string); t != "" {
			return t
		}
	}
	return r.URL.Query().Get("token")
}

func giftOrderAuthed(o *giftOrder, token string) bool {
	if o == nil || token == "" {
		return false
	}
	var n int
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM paid_order WHERE id=? AND token_hash=?",
		o.ID, hashToken(token)).Scan(&n)
	return n == 1
}

// POST /api/sofreh/{id}/gift-orders {kind}, header Idempotency-Key.
// Replaying the same key as the same guest returns the same order
// (with a rotated token) instead of creating a second one.
func handleGiftOrderCreate(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "gift-order", 20, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	idem := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if idem == "" || len(idem) > 128 {
		bad(w, "کلید یکتایی سفارش نیست.", 400)
		return
	}
	id := r.PathValue("id")
	if getSofreh(id) == nil {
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
	entry, _ := itemConfigOf(kind)
	if entry.PlusURL == "" {
		bad(w, "این چیدنی هنوز برای خرید از دارمت پلاس آماده نیست.", 409)
		return
	}
	if !adminSignedIn(r) && !itemPlaceable(kind) {
		bad(w, "این چیدنی فعلاً خاموشه.", 403)
		return
	}
	guestIDVal, newGuest := guestID(r)
	guestHash := hashToken(guestIDVal)
	expireGiftOrders()
	// Idempotent replay: same guest + key returns the existing order.
	if existing, err := scanGiftOrder(sqldbRead.QueryRow(
		"SELECT "+giftOrderCols+" FROM paid_order WHERE guest_hash=? AND idempotency_key=?",
		guestHash, idem)); err == nil {
		if stalePaidOrder(existing.Kind, existing.Amount) {
			expireStaleOrder(existing.ID)
			bad(w, staleOrderMsg, 409)
			return
		}
		if existing.SofrehID != id || existing.Kind != kind || existing.Channel != "plus" {
			bad(w, "این کلید یکتایی برای سفارش دیگه‌ای استفاده شده.", 409)
			return
		}
		token := newToken()
		if _, err := sqldb.Exec("UPDATE paid_order SET token_hash=? WHERE id=?", hashToken(token), existing.ID); err != nil {
			w.WriteHeader(500)
			return
		}
		if newGuest {
			setCookie(w, guestCookie, guestIDVal, guestMaxAge)
		}
		writeJSON(w, 200, map[string]any{
			"order": existing, "token": token, "productUrl": entry.PlusURL, "replayed": true,
		})
		return
	}
	if !adminSignedIn(r) && guestItemInChain(groupIDOf(id), guestHash) {
		bad(w, duplicateGuest, 409)
		return
	}
	now := nowMs()
	expires := now + giftOrderTTLms
	order := giftOrder{
		ID: newID(), Code: "YL-" + strings.ToUpper(newHex(3)),
		SofrehID: id, Kind: kind, Amount: amount, Status: "pending",
		Channel: "plus", ProductID: entry.PlusProductID,
		CreatedAt: now, ExpiresAt: &expires,
	}
	token := newToken()
	_, err := sqldb.Exec(`INSERT INTO paid_order
		(id, code, token_hash, sofreh_id, group_id, kind, amount, guest_hash, status, created_at,
		 channel, idempotency_key, daramet_product_id, expires_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, 'plus', ?, ?, ?)`,
		order.ID, order.Code, hashToken(token), id, groupIDOf(id), kind, amount,
		guestHash, now, idem, entry.PlusProductID, expires)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	if newGuest {
		setCookie(w, guestCookie, guestIDVal, guestMaxAge)
	}
	writeJSON(w, 200, map[string]any{
		"order": order, "token": token, "productUrl": entry.PlusURL,
	})
}

// GET /api/gift-orders/{id} with X-Order-Token header (or ?token=).
func handleGiftOrderStatus(w http.ResponseWriter, r *http.Request) {
	expireGiftOrders()
	o := getGiftOrder(r.PathValue("id"))
	if !giftOrderAuthed(o, giftOrderToken(r, nil)) {
		bad(w, "سفارش پیدا نشد.", 404)
		return
	}
	entry, _ := itemConfigOf(o.Kind)
	writeJSON(w, 200, withGiftLink(map[string]any{"order": o, "productUrl": entry.PlusURL}, o))
}

// POST /api/gift-orders/{id}/claim {token, ref?, email?}: the guest
// bought the Plus product and came back. Tries imported-sale match,
// then the Daramet API; anything else lands in manual_review.
func handleGiftOrderClaim(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "gift-claim", 30, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	body, _, _ := decodeJSONCapped(r, maxJSONBody)
	expireGiftOrders()
	o := getGiftOrder(r.PathValue("id"))
	if !giftOrderAuthed(o, giftOrderToken(r, body)) {
		bad(w, "سفارش پیدا نشد.", 404)
		return
	}
	switch o.Status {
	case "verified":
		writeJSON(w, 200, withGiftLink(map[string]any{"ok": true, "status": "verified", "order": o}, o))
		return
	case "redeemed", "used":
		writeJSON(w, 200, map[string]any{"ok": true, "status": o.Status, "order": o})
		return
	case "rejected", "refunded":
		bad(w, "این سفارش تأیید نشد.", 402)
		return
	case "expired":
		bad(w, "مهلت این سفارش تموم شده؛ یه سفارش تازه بساز.", 410)
		return
	}
	if stalePaidOrder(o.Kind, o.Amount) {
		expireStaleOrder(o.ID)
		bad(w, staleOrderMsg, 409)
		return
	}
	ref, _ := body["ref"].(string)
	ref = strings.TrimSpace(ref)
	email, _ := body["email"].(string)
	eh := emailHash(email)
	if ref != "" || eh != "" {
		// daramet_ref is unique: a ref already attached to another
		// order can never verify this one.
		_, err := sqldb.Exec(`UPDATE paid_order SET
			daramet_ref = CASE WHEN ? <> '' THEN ? ELSE daramet_ref END,
			buyer_email_hash = CASE WHEN ? <> '' THEN ? ELSE buyer_email_hash END,
			claimed_at = COALESCE(claimed_at, ?)
			WHERE id=?`, ref, ref, eh, eh, nowMs(), o.ID)
		if err != nil {
			_, _ = sqldb.Exec("UPDATE paid_order SET status='manual_review', claimed_at=COALESCE(claimed_at,?) WHERE id=? AND status IN ('pending','claimed','manual_review')", nowMs(), o.ID)
			writeJSON(w, 202, map[string]any{"ok": false, "status": "manual_review", "reason": "ref_conflict", "order": getGiftOrder(o.ID)})
			return
		}
		o = getGiftOrder(o.ID)
	}
	_, _ = sqldb.Exec("UPDATE paid_order SET status='claimed', claimed_at=COALESCE(claimed_at,?) WHERE id=? AND status IN ('pending','manual_review')", nowMs(), o.ID)
	if tryVerifyGiftOrder(r.Context(), o.ID) {
		vo := getGiftOrder(o.ID)
		writeJSON(w, 200, withGiftLink(map[string]any{"ok": true, "status": "verified", "order": vo}, vo))
		return
	}
	auto, _ := body["auto"].(bool)
	if !auto {
		_, _ = sqldb.Exec("UPDATE paid_order SET status='manual_review' WHERE id=? AND status='claimed'", o.ID)
	}
	st := "manual_review"
	if auto {
		st = "claimed"
	}
	writeJSON(w, 202, map[string]any{
		"ok": false, "status": st, "reason": "not_found_yet",
		"retryAfterMs": 5000, "order": getGiftOrder(o.ID),
	})
}

// POST /api/gift-orders/{id}/redeem {token}: checks the order can
// redeem. The actual spend happens atomically inside the placement
// transaction (consumePaidOrder), so calling this alone never burns
// a paid gift.
func handleGiftOrderRedeem(w http.ResponseWriter, r *http.Request) {
	body, _, _ := decodeJSONCapped(r, maxJSONBody)
	expireGiftOrders()
	o := getGiftOrder(r.PathValue("id"))
	if !giftOrderAuthed(o, giftOrderToken(r, body)) {
		bad(w, "سفارش پیدا نشد.", 404)
		return
	}
	switch o.Status {
	case "verified":
		writeJSON(w, 200, map[string]any{"ok": true, "redeemable": true, "status": o.Status, "order": o})
	case "redeemed", "used":
		bad(w, "این هدیه قبلاً چیده شده.", 409)
	default:
		bad(w, "این سفارش هنوز تأیید نشده.", 402)
	}
}

// amountAtLeastFloor: Plus prices can be paid at or above the item
// price (tiers / supporter amounts); Toman or Rial.
func amountAtLeastFloor(amt, floorToman int64) bool {
	return amt >= floorToman
}

// matchImportedSale verifies an order against admin-imported Plus
// sales. The sale row is claimed atomically (matched_order_id was
// NULL), so one purchase can never verify two orders.
func matchImportedSale(o *giftOrder) bool {
	if o == nil {
		return false
	}
	rows, err := sqldbRead.Query(`SELECT id, amount FROM plus_sale
		WHERE matched_order_id IS NULL AND amount >= ?
		AND ((? <> '' AND daramet_ref = ?) OR (? <> '' AND buyer_email_hash = ? AND (kind = ? OR kind IS NULL OR kind = '')))
		ORDER BY created_at LIMIT 5`,
		o.Amount, o.DarametRef, o.DarametRef, o.buyerEmailHash, o.buyerEmailHash, o.Kind)
	if err != nil {
		return false
	}
	defer rows.Close()
	var saleIDs []string
	for rows.Next() {
		var saleID string
		var amt int64
		if rows.Scan(&saleID, &amt) == nil {
			saleIDs = append(saleIDs, saleID)
		}
	}
	for _, saleID := range saleIDs {
		res, err := sqldb.Exec("UPDATE plus_sale SET matched_order_id=? WHERE id=? AND matched_order_id IS NULL", o.ID, saleID)
		if err != nil {
			continue
		}
		if n, _ := res.RowsAffected(); n != 1 {
			continue
		}
		res, err = sqldb.Exec(`UPDATE paid_order SET status='verified', claimed_at=COALESCE(claimed_at,?)
			WHERE id=? AND status IN ('pending','claimed','manual_review')`, nowMs(), o.ID)
		if err == nil {
			if n, _ := res.RowsAffected(); n == 1 {
				return true
			}
		}
		// Order moved on (rejected/expired) meanwhile: release the sale.
		_, _ = sqldb.Exec("UPDATE plus_sale SET matched_order_id=NULL WHERE id=? AND matched_order_id=?", saleID, o.ID)
	}
	return false
}

// matchImportedSaleAuto: guest is back on the sofreh, no ref typed.
// An unmatched imported sale of the same kind/product, amount at or
// above floor, bought after this order was created (small clock
// slack), verifies the oldest such claimed order. Sale claim is
// atomic, so one purchase verifies exactly one order.
func matchImportedSaleAuto(o *giftOrder) bool {
	if o == nil {
		return false
	}
	// Only the oldest open claimed order for this kind may auto-match,
	// so two waiting guests cannot steal each other's purchase.
	var oldest string
	err := sqldbRead.QueryRow(`SELECT id FROM paid_order WHERE channel='plus'
		AND status IN ('claimed','manual_review') AND kind=? AND amount<=?
		ORDER BY created_at LIMIT 1`, o.Kind, o.Amount).Scan(&oldest)
	if err != nil || oldest != o.ID {
		return false
	}
	rows, err := sqldbRead.Query(`SELECT id, daramet_ref FROM plus_sale
		WHERE matched_order_id IS NULL AND amount >= ?
		AND (kind = ? OR (? <> '' AND product_id = ?))
		AND COALESCE(purchased_at, created_at) >= ? - 120000
		ORDER BY COALESCE(purchased_at, created_at) LIMIT 5`,
		o.Amount, o.Kind, o.ProductID, o.ProductID, o.CreatedAt)
	if err != nil {
		return false
	}
	defer rows.Close()
	type sale struct{ id, ref string }
	var sales []sale
	for rows.Next() {
		var x sale
		if rows.Scan(&x.id, &x.ref) == nil {
			sales = append(sales, x)
		}
	}
	for _, x := range sales {
		res, err := sqldb.Exec("UPDATE plus_sale SET matched_order_id=? WHERE id=? AND matched_order_id IS NULL", o.ID, x.id)
		if err != nil {
			continue
		}
		if n, _ := res.RowsAffected(); n != 1 {
			continue
		}
		res, err = sqldb.Exec(`UPDATE paid_order SET status='verified',
			daramet_ref=COALESCE(NULLIF(daramet_ref,''), ?),
			claimed_at=COALESCE(claimed_at,?) WHERE id=? AND status IN ('claimed','manual_review')`, x.ref, nowMs(), o.ID)
		if err == nil {
			if n, _ := res.RowsAffected(); n == 1 {
				return true
			}
		}
		_, _ = sqldb.Exec("UPDATE plus_sale SET matched_order_id=NULL WHERE id=? AND matched_order_id=?", x.id, o.ID)
	}
	return false
}

// autoDonationRowMatches: a recent Daramet row (if Plus purchases
// surface in the donations API) with amount at/above floor, time
// after order creation, and product id in text when available.
// Without a product identifier it only counts for the oldest claimed
// order of that kind, and the row id is stored as daramet_ref
// (unique) so the same row can never verify a second order.
func autoDonationRowMatches(row donationRow, o *giftOrder) bool {
	if o == nil || o.Status != "claimed" && o.Status != "manual_review" {
		return false
	}
	amt := row.Amount
	if amt >= o.Amount*10 && amt%10 == 0 {
		amt = amt / 10
	}
	if amt < o.Amount {
		return false
	}
	if row.Timestamp > 0 && row.Timestamp*1000 < o.CreatedAt-120000 {
		return false
	}
	if o.ProductID != "" && strings.Contains(row.Message, o.ProductID) {
		return true
	}
	if donationCodeInText(row.Message, o.Code) {
		return true
	}
	// No identifier in the row: ambiguity guard over orders that
	// actually clicked through to Daramet. A mere tap creates a
	// claimed order (auto-check starts immediately), so counting
	// those let one abandoned tap block every real buyer of the
	// same item forever.
	// Product-less rows must match the exact price (Toman or Rial):
	// a 100k purchase must never unlock a 50k item.
	if amt != o.Amount || o.payClickedAt == nil {
		return false
	}
	var n int
	_ = sqldbRead.QueryRow(`SELECT COUNT(*) FROM paid_order WHERE channel='plus'
		AND status IN ('claimed','manual_review') AND kind=? AND amount=?
		AND pay_clicked_at IS NOT NULL`, o.Kind, o.Amount).Scan(&n)
	return n == 1
}

func markGiftVerifiedRef(orderID, ref string) bool {
	if ref == "" {
		return markGiftVerified(orderID)
	}
	res, err := sqldb.Exec(`UPDATE paid_order SET status='verified',
		daramet_ref=COALESCE(NULLIF(daramet_ref,''), ?),
		claimed_at=COALESCE(claimed_at,?) WHERE id=? AND channel='plus'
		AND status IN ('pending','claimed','manual_review')`, ref, nowMs(), orderID)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n == 1
}

// giftDonationMatches: amount at/above floor and an identifier
// visible. Code in text always counts; ref/product only when the
// guest has claimed (allowWeak), since any buyer of the same product
// would otherwise match.
func giftDonationMatches(d map[string]any, o *giftOrder, allowWeak bool) bool {
	amt, ok := donationAmount(d)
	if !ok || !amountAtLeastFloor(amt, o.Amount) {
		return false
	}
	text := donationText(d)
	if donationCodeInText(text, o.Code) {
		return true
	}
	if !allowWeak {
		return false
	}
	if o.DarametRef != "" && strings.Contains(normalizeCodeText(text), normalizeCodeText(o.DarametRef)) {
		return true
	}
	if o.ProductID != "" {
		for _, v := range d {
			if s, isStr := v.(string); isStr && strings.Contains(s, o.ProductID) {
				return true
			}
		}
	}
	return false
}

func verifyGiftOrderWithDaramet(ctx context.Context, o *giftOrder) bool {
	if !darametTokenSet() || o == nil {
		return false
	}
	allowWeak := o.Status == "claimed" || o.Status == "manual_review"
	// Plus purchases never carry our order code, so searching for it
	// only burns Daramet rate budget and stalls the guest. Search
	// only a typed ref; the recent-rows scan below does auto-match.
	terms := []string{}
	if o.DarametRef != "" {
		terms = append(terms, o.DarametRef)
	}
	for _, term := range terms {
		donations, err := darametSearchDonations(ctx, term)
		if err != nil {
			continue
		}
		for _, d := range donations {
			if giftDonationMatches(d, o, allowWeak) {
				return markGiftVerified(o.ID)
			}
		}
	}
	if rows, err := darametRecentDonations(ctx); err == nil {
		for _, row := range rows {
			// Code in text is a strong identifier at any time; the
			// weak product/ref match must also be exact-amount and
			// after this order, and stores the row id so the same
			// purchase cannot verify a second order.
			d := map[string]any{"amount": row.Amount, "message": row.Message}
			if donationCodeInText(row.Message, o.Code) && giftDonationMatches(d, o, allowWeak) {
				return markGiftVerifiedRef(o.ID, row.ID)
			}
			if autoDonationRowMatches(row, o) && markGiftVerifiedRef(o.ID, row.ID) {
				return true
			}
		}
	}
	return false
}

func markGiftVerified(orderID string) bool {
	res, err := sqldb.Exec(`UPDATE paid_order SET status='verified', claimed_at=COALESCE(claimed_at,?)
		WHERE id=? AND channel='plus' AND status IN ('pending','claimed','manual_review')`, nowMs(), orderID)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n == 1
}

// tryVerifyGiftOrder runs both verification routes for one order.
func tryVerifyGiftOrder(ctx context.Context, orderID string) bool {
	expireGiftOrders()
	o := getGiftOrder(orderID)
	if o == nil {
		return false
	}
	if o.Status == "verified" {
		return true
	}
	if o.Status != "pending" && o.Status != "claimed" && o.Status != "manual_review" {
		return false
	}
	if matchImportedSale(o) {
		return true
	}
	if o.Status == "claimed" && matchImportedSaleAuto(o) {
		return true
	}
	return verifyGiftOrderWithDaramet(ctx, o)
}

// giftLinkForVerified mints the dynamic gift link the first time a
// verified order is seen by its buyer. Later calls return only the
// status; the buyer can rotate via the gift-link endpoint.
func giftLinkForVerified(o *giftOrder) map[string]any {
	if o == nil || o.Status != "verified" {
		return nil
	}
	if giftLinkStatusForOrder(o.ID) == "none" {
		if token, expires, ok := issueGiftLinkForOrder(o.ID); ok {
			return map[string]any{"giftLink": "/gift/" + token, "giftLinkStatus": "open", "giftLinkExpiresAt": *expires}
		}
	}
	return map[string]any{"giftLinkStatus": giftLinkStatusForOrder(o.ID)}
}

func withGiftLink(base map[string]any, o *giftOrder) map[string]any {
	for k, v := range giftLinkForVerified(o) {
		base[k] = v
	}
	return base
}

// POST /api/gift-orders/{id}/gift-link {token}: (re)issue the dynamic
// single-use gift link for a verified order. Rotating invalidates
// the previous link. Redeemed orders get no new link.
func handleGiftOrderGiftLink(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "gift-link", 30, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	body, _, _ := decodeJSONCapped(r, maxJSONBody)
	o, _ := scanGiftOrder(sqldbRead.QueryRow("SELECT "+giftOrderCols+" FROM paid_order WHERE id=?", r.PathValue("id")))
	if !giftOrderAuthed(o, giftOrderToken(r, body)) {
		bad(w, "سفارش پیدا نشد.", 404)
		return
	}
	if o.Status == "redeemed" || o.Status == "used" {
		bad(w, "این هدیه قبلاً چیده شده و لینک تازه‌ای نداره.", 409)
		return
	}
	if o.Status != "verified" {
		bad(w, "اول خریدت باید تأیید بشه.", 402)
		return
	}
	token, expires, ok := issueGiftLinkForOrder(o.ID)
	if !ok {
		bad(w, "لینک هدیه ساخته نشد، دوباره امتحان کن.", 500)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "giftLink": "/gift/" + token,
		"giftLinkStatus": "open", "giftLinkExpiresAt": *expires, "order": o})
}

// ── Admin ───────────────────────────────────────────────────────────

type plusSale struct {
	ID           string `json:"id"`
	Ref          string `json:"ref"`
	ProductID    string `json:"productId,omitempty"`
	Kind         string `json:"kind,omitempty"`
	Amount       int64  `json:"amount"`
	PurchasedAt  *int64 `json:"purchasedAt,omitempty"`
	MatchedOrder string `json:"matchedOrderId,omitempty"`
	CreatedAt    int64  `json:"createdAt"`
}

// GET /api/admin/gift-orders — Plus orders + imported sales.
func handleAdminGiftOrders(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	expireGiftOrders()
	orders := []giftOrder{}
	rows, err := sqldbRead.Query("SELECT " + giftOrderCols + " FROM paid_order WHERE channel='plus' ORDER BY created_at DESC LIMIT 200")
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			if o, err := scanGiftOrder(rows); err == nil {
				orders = append(orders, *o)
			}
		}
	}
	sales := []plusSale{}
	srows, err := sqldbRead.Query(`SELECT id, daramet_ref, COALESCE(product_id,''), COALESCE(kind,''),
		amount, purchased_at, COALESCE(matched_order_id,''), created_at
		FROM plus_sale ORDER BY created_at DESC LIMIT 200`)
	if err == nil {
		defer srows.Close()
		for srows.Next() {
			var s plusSale
			var purchased sql.NullInt64
			if srows.Scan(&s.ID, &s.Ref, &s.ProductID, &s.Kind, &s.Amount, &purchased, &s.MatchedOrder, &s.CreatedAt) == nil {
				if purchased.Valid {
					s.PurchasedAt = &purchased.Int64
				}
				sales = append(sales, s)
			}
		}
	}
	writeJSON(w, 200, map[string]any{"orders": orders, "sales": sales})
}

// POST /api/admin/gift-orders {id, action: approve|reject|refund|expire}
func handleAdminGiftOrderAction(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	body, _, _ := decodeJSONCapped(r, maxJSONBody)
	id, _ := body["id"].(string)
	action, _ := body["action"].(string)
	var query string
	switch action {
	case "approve":
		query = `UPDATE paid_order SET status='verified', claimed_at=COALESCE(claimed_at,?)
			WHERE id=? AND channel='plus' AND status IN ('pending','claimed','manual_review','rejected','expired')`
	case "reject":
		query = `UPDATE paid_order SET status='rejected'
			WHERE id=? AND channel='plus' AND status IN ('pending','claimed','manual_review','verified') AND ? IS NOT NULL`
	case "refund":
		query = `UPDATE paid_order SET status='refunded', refunded_at=?
			WHERE id=? AND channel='plus' AND status <> 'refunded'`
	case "expire":
		query = `UPDATE paid_order SET status='expired'
			WHERE id=? AND channel='plus' AND status IN ('pending','claimed','manual_review') AND ? IS NOT NULL`
	default:
		bad(w, "عملیات نامعتبره.", 400)
		return
	}
	var res sql.Result
	var err error
	if action == "approve" || action == "refund" {
		res, err = sqldb.Exec(query, nowMs(), id)
	} else {
		res, err = sqldb.Exec(query, id, nowMs())
	}
	if err != nil {
		w.WriteHeader(500)
		return
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		bad(w, "سفارش پیدا نشد یا وضعیتش اجازه نمی‌ده.", 409)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "order": getGiftOrder(id)})
}

// POST /api/admin/plus-sales/import {sales:[{ref, productId, kind,
// amount, email, purchasedAt}]} — manual import/match of Plus sales
// from Hadi's Daramet panel. Amounts in Toman. After importing, open
// gift orders are matched immediately.
func handleAdminPlusSalesImport(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	b, ok := cappedJSONBody(w, r, 256000, "پیام خیلی بلنده.")
	if !ok {
		return
	}
	rawList, isList := jsField(b, "sales").([]any)
	if !isList || len(rawList) == 0 || len(rawList) > 500 {
		bad(w, "لیست فروش نامعتبره.", 400)
		return
	}
	imported := 0
	for _, raw := range rawList {
		m, isMap := raw.(map[string]any)
		if !isMap {
			bad(w, "لیست فروش نامعتبره.", 400)
			return
		}
		ref, _ := m["ref"].(string)
		ref = strings.TrimSpace(ref)
		amountF, _ := m["amount"].(float64)
		if ref == "" || len(ref) > 200 || amountF <= 0 {
			bad(w, "هر فروش مرجع و مبلغ مثبت می‌خواد.", 400)
			return
		}
		productID, _ := m["productId"].(string)
		kind, _ := m["kind"].(string)
		if kind != "" {
			if _, paid := paidItemPrices()[kind]; !paid {
				bad(w, "چیدنی فروش نامعتبره.", 400)
				return
			}
		}
		email, _ := m["email"].(string)
		var purchased any
		if pf, isNum := m["purchasedAt"].(float64); isNum && pf > 0 {
			purchased = int64(pf)
		}
		_, err := sqldb.Exec(`INSERT INTO plus_sale
			(id, daramet_ref, product_id, kind, amount, buyer_email_hash, purchased_at, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(daramet_ref) DO UPDATE SET
				product_id=excluded.product_id, kind=excluded.kind,
				amount=excluded.amount, buyer_email_hash=excluded.buyer_email_hash,
				purchased_at=excluded.purchased_at
			WHERE plus_sale.matched_order_id IS NULL`,
			newID(), ref, strings.TrimSpace(productID), kind, int64(amountF),
			emailHash(email), purchased, nowMs())
		if err != nil {
			w.WriteHeader(500)
			return
		}
		imported++
	}
	matched := matchOpenGiftOrders(r.Context())
	writeJSON(w, 200, map[string]any{"ok": true, "imported": imported, "matched": matched})
}

// matchOpenGiftOrders retries verification for every open gift order
// (after a sales import, and from the poller).
func matchOpenGiftOrders(ctx context.Context) int {
	expireGiftOrders()
	rows, err := sqldbRead.Query(`SELECT id FROM paid_order
		WHERE channel='plus' AND status IN ('pending','claimed','manual_review')
		ORDER BY created_at DESC LIMIT 100`)
	if err != nil {
		return 0
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	matched := 0
	for _, id := range ids {
		if tryVerifyGiftOrder(ctx, id) {
			matched++
		}
	}
	return matched
}
