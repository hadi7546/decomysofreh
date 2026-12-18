package app

import (
	"database/sql"
	"net/http"
	"regexp"
	"strings"
	"sync"
)

// Purchase registration (ثبت خرید جدید, Hadi 2026-12-18): a buyer
// whose paid item did not verify automatically registers the purchase
// on /contact — name, email, the item they bought and an optional
// note (payment code / amount / time). It lands in the admin verify
// queue (پولی‌ها); approval mints a one-time gift link for that item,
// shown back to the same browser on /contact. The older email-only
// claim handler below stays for order-bound claims; contact claims
// never auto-approve against imported Plus sales.

func ensurePaymentClaimSchema() {
	_, _ = sqldb.Exec(`CREATE TABLE IF NOT EXISTS payment_claim (
		id TEXT PRIMARY KEY,
		token_hash TEXT NOT NULL,
		email TEXT NOT NULL,
		kind TEXT NOT NULL DEFAULT '',
		sofreh_id TEXT NOT NULL DEFAULT '',
		order_id TEXT NOT NULL DEFAULT '',
		status TEXT NOT NULL DEFAULT 'pending',
		gift_token TEXT NOT NULL DEFAULT '',
		created_at INTEGER NOT NULL,
		decided_at INTEGER,
		sender_hash TEXT NOT NULL DEFAULT '',
		name TEXT NOT NULL DEFAULT '',
		note TEXT NOT NULL DEFAULT '',
		amount INTEGER NOT NULL DEFAULT 0
	)`)
	for _, col := range []string{
		"payment_claim ADD COLUMN sender_hash TEXT NOT NULL DEFAULT ''",
		"payment_claim ADD COLUMN name TEXT NOT NULL DEFAULT ''",
		"payment_claim ADD COLUMN note TEXT NOT NULL DEFAULT ''",
		"payment_claim ADD COLUMN amount INTEGER NOT NULL DEFAULT 0",
	} {
		_, _ = sqldb.Exec("ALTER TABLE " + col)
	}
	_, _ = sqldb.Exec("CREATE INDEX IF NOT EXISTS payment_claim_sender ON payment_claim (sender_hash, created_at)")
	_, _ = sqldb.Exec("CREATE INDEX IF NOT EXISTS payment_claim_status ON payment_claim (status, created_at)")
}

// paymentClaimMu serializes approve/reject so a double click (or two
// admin tabs) can never mint two gift links for one purchase.
var paymentClaimMu sync.Mutex

type paymentClaim struct {
	ID        string `json:"id"`
	Name      string `json:"name,omitempty"`
	Email     string `json:"email"`
	Note      string `json:"note,omitempty"`
	Amount    int64  `json:"amount,omitempty"`
	GiftLink  string `json:"giftLink,omitempty"`
	Kind      string `json:"kind,omitempty"`
	SofrehID  string `json:"sofrehId,omitempty"`
	Sofreh    string `json:"sofrehName,omitempty"`
	OrderID   string `json:"orderId,omitempty"`
	Status    string `json:"status"`
	CreatedAt int64  `json:"createdAt"`
	DecidedAt *int64 `json:"decidedAt,omitempty"`
	giftToken string
}

const paymentClaimCols = `c.id, COALESCE(c.name,''), c.email, COALESCE(c.note,''), COALESCE(c.amount,0),
	c.kind, c.sofreh_id, COALESCE(s.name,''), c.order_id,
	c.status, c.created_at, c.decided_at, c.gift_token`

func scanPaymentClaim(row interface{ Scan(...any) error }) (*paymentClaim, error) {
	var c paymentClaim
	var decided sql.NullInt64
	err := row.Scan(&c.ID, &c.Name, &c.Email, &c.Note, &c.Amount, &c.Kind, &c.SofrehID, &c.Sofreh, &c.OrderID,
		&c.Status, &c.CreatedAt, &decided, &c.giftToken)
	if err != nil {
		return nil, err
	}
	if decided.Valid {
		c.DecidedAt = &decided.Int64
	}
	return &c, nil
}

func getPaymentClaim(id string) *paymentClaim {
	ensurePaymentClaimSchema()
	c, err := scanPaymentClaim(sqldbRead.QueryRow(
		"SELECT "+paymentClaimCols+" FROM payment_claim c LEFT JOIN sofreh s ON s.id=c.sofreh_id WHERE c.id=?", id))
	if err != nil {
		return nil
	}
	return c
}

var claimEmailRe = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)

// POST /api/payment-claims {email, orderId?, token?, kind?, sofrehId?}
func handlePaymentClaimCreate(w http.ResponseWriter, r *http.Request) {
	ensurePaymentClaimSchema()
	if rateLimited(r, "payment-claim", 10, 60*60*1000) {
		bad(w, "چند بار فرستادی. یه ساعت دیگه دوباره امتحان کن.", 429)
		return
	}
	body, _, ok := decodeJSONCapped(r, maxJSONBody)
	if !ok {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	if jsTruthy(body["website"]) {
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	email, _ := body["email"].(string)
	email = strings.ToLower(strings.TrimSpace(email))
	if len(email) > 254 || !claimEmailRe.MatchString(email) {
		bad(w, "یه ایمیل درست بزن.", 400)
		return
	}
	kind, _ := body["kind"].(string)
	sofrehID, _ := body["sofrehId"].(string)
	orderID, _ := body["orderId"].(string)
	orderToken, _ := body["token"].(string)
	if kind != "" {
		if _, paid := paidItemPrices()[kind]; !paid {
			kind = ""
		}
	}
	if sofrehID != "" && getSofreh(sofrehID) == nil {
		sofrehID = ""
	}
	// Order context is trusted only with its token.
	if orderID != "" {
		o, err := scanGiftOrder(sqldbRead.QueryRow(
			"SELECT "+giftOrderCols+" FROM paid_order WHERE id=?", orderID))
		if err != nil || !giftOrderAuthed(o, orderToken) {
			orderID = ""
		} else {
			kind, sofrehID = o.Kind, o.SofrehID
			_, _ = sqldb.Exec(`UPDATE paid_order SET buyer_email_hash=?,
				claimed_at=COALESCE(claimed_at,?),
				status=CASE WHEN status IN ('pending','claimed') THEN 'manual_review' ELSE status END
				WHERE id=?`, emailHash(email), nowMs(), orderID)
		}
	}
	// Same email + same order already pending: hand back that claim.
	if orderID != "" {
		var existingID string
		if sqldbRead.QueryRow(`SELECT id FROM payment_claim
			WHERE email=? AND order_id=? AND status='pending' ORDER BY created_at DESC LIMIT 1`,
			email, orderID).Scan(&existingID) == nil {
			token := newHex(16)
			_, _ = sqldb.Exec("UPDATE payment_claim SET token_hash=? WHERE id=?", hashToken(token), existingID)
			writeJSON(w, 200, map[string]any{"ok": true, "claim": getPaymentClaim(existingID), "token": token})
			return
		}
	}
	claim := paymentClaim{
		ID: newID(), Email: email, Kind: kind, SofrehID: sofrehID,
		OrderID: orderID, Status: "pending", CreatedAt: nowMs(),
	}
	token := newHex(16)
	if _, err := sqldb.Exec(`INSERT INTO payment_claim
		(id, token_hash, email, kind, sofreh_id, order_id, status, created_at)
		VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
		claim.ID, hashToken(token), email, kind, sofrehID, orderID, claim.CreatedAt); err != nil {
		w.WriteHeader(500)
		return
	}
	autoApproveClaims()
	writeJSON(w, 200, map[string]any{"ok": true, "claim": getPaymentClaim(claim.ID), "token": token})
}

// GET /api/payment-claims/{id}?token= — buyer polls for the decision.
func handlePaymentClaimStatus(w http.ResponseWriter, r *http.Request) {
	c := getPaymentClaim(r.PathValue("id"))
	token := r.URL.Query().Get("token")
	if c == nil || token == "" {
		bad(w, "درخواست پیدا نشد.", 404)
		return
	}
	var n int
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM payment_claim WHERE id=? AND token_hash=?",
		c.ID, hashToken(token)).Scan(&n)
	if n != 1 {
		bad(w, "درخواست پیدا نشد.", 404)
		return
	}
	out := map[string]any{"ok": true, "claim": c}
	if c.Status == "approved" && c.giftToken != "" {
		out["giftLink"] = "/gift/" + c.giftToken
	}
	writeJSON(w, 200, out)
}

type purchaseItem struct {
	Kind  string `json:"kind"`
	Name  string `json:"name"`
	Price int64  `json:"price"`
}

// purchaseItems: all six paid items a buyer can register, including
// ones currently disabled in the guest picker (Hadi 2026-12-18: «۶ تا
// چیدنی پولی داریم») — a purchase may predate the disabling, and the
// gift link minted on approval places even a disabled kind.
func purchaseItems() []purchaseItem {
	byKind := map[string]purchaseItem{}
	for _, e := range itemCatalog() {
		if e.Paid {
			byKind[e.Kind] = purchaseItem{Kind: e.Kind, Name: e.Name, Price: e.Price}
		}
	}
	out := []purchaseItem{}
	for _, kind := range []string{"chocolate", "flowerpot", "pinecone", "beetroot", "teaglass", "tangerine"} {
		if it, ok := byKind[kind]; ok {
			out = append(out, it)
			delete(byKind, kind)
		}
	}
	for _, it := range byKind {
		out = append(out, it)
	}
	return out
}

func ownPurchaseClaims(senderHash string) []paymentClaim {
	ensurePaymentClaimSchema()
	out := []paymentClaim{}
	rows, err := sqldbRead.Query("SELECT "+paymentClaimCols+` FROM payment_claim c
		LEFT JOIN sofreh s ON s.id=c.sofreh_id
		WHERE c.sender_hash=? ORDER BY c.created_at DESC LIMIT 50`, senderHash)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		if c, err := scanPaymentClaim(rows); err == nil {
			if c.Status == "approved" && c.giftToken != "" {
				c.GiftLink = "/gift/" + c.giftToken
			}
			out = append(out, *c)
		}
	}
	return out
}

// GET /api/purchase-claims — items to pick from + this browser's own
// registered purchases (identity = the contact cookie, like tickets).
func handlePurchaseClaims(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	claims := []paymentClaim{}
	if token := readCookie(r, contactCookie); len(token) == 32 && isB64u(token, 32, 32) {
		claims = ownPurchaseClaims(hashToken(token))
	}
	writeJSON(w, 200, map[string]any{"items": purchaseItems(), "claims": claims})
}

// POST /api/purchase-claims {name, email, kind, note?} — register a
// purchase for manual verification in the admin queue.
func handlePurchaseClaimCreate(w http.ResponseWriter, r *http.Request) {
	ensurePaymentClaimSchema()
	if rateLimited(r, "purchase-claim", 5, 60*60*1000) {
		bad(w, "چند بار فرستادی. یه ساعت دیگه دوباره امتحان کن.", 429)
		return
	}
	body, _, ok := decodeJSONCapped(r, maxJSONBody)
	if !ok {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	if jsTruthy(body["website"]) {
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	name, nameOK := cleanText(body["name"], 100, false)
	if !nameOK {
		bad(w, "اسمت رو بنویس.", 400)
		return
	}
	email, _ := body["email"].(string)
	email = strings.ToLower(strings.TrimSpace(email))
	if len(email) > 254 || !claimEmailRe.MatchString(email) {
		bad(w, "یه ایمیل درست بزن.", 400)
		return
	}
	kind, _ := body["kind"].(string)
	var item *purchaseItem
	for _, it := range purchaseItems() {
		if it.Kind == kind {
			found := it
			item = &found
			break
		}
	}
	if item == nil {
		bad(w, "چیدنی‌ای که خریدی رو انتخاب کن.", 400)
		return
	}
	note := ""
	if raw, present := body["note"]; present {
		if s, isStr := raw.(string); isStr && strings.TrimSpace(s) != "" {
			cleaned, noteOK := cleanText(raw, 500, true)
			if !noteOK {
				bad(w, "توضیح خیلی بلنده.", 400)
				return
			}
			note = cleaned
		}
	}
	senderID, minted := contactID(r)
	senderHash := hashToken(senderID)
	if ticketSenderBlocked(senderHash, sessionSofreh(readCookie(r, ownerCookie))) {
		bad(w, "دسترسی ثبت خرید برای تو بسته شده.", 403)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	if minted {
		setCookie(w, contactCookie, senderID, contactMaxAge)
	}
	// Same browser + email + item already waiting: hand that one back
	// instead of stacking duplicates in the verify queue.
	var existingID string
	if sqldbRead.QueryRow(`SELECT id FROM payment_claim
		WHERE sender_hash=? AND email=? AND kind=? AND status='pending'
		ORDER BY created_at DESC LIMIT 1`, senderHash, email, kind).Scan(&existingID) == nil {
		writeJSON(w, 200, map[string]any{"ok": true, "duplicate": true, "claim": getPaymentClaim(existingID)})
		return
	}
	claim := paymentClaim{
		ID: newID(), Name: name, Email: email, Note: note, Amount: item.Price,
		Kind: kind, Status: "pending", CreatedAt: nowMs(),
	}
	if _, err := sqldb.Exec(`INSERT INTO payment_claim
		(id, token_hash, sender_hash, name, email, note, amount, kind, status, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
		claim.ID, hashToken(newHex(16)), senderHash, name, email, note, item.Price, kind, claim.CreatedAt); err != nil {
		w.WriteHeader(500)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "claim": getPaymentClaim(claim.ID)})
}

// GET /api/admin/payment-claims
func handleAdminPaymentClaims(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	ensurePaymentClaimSchema()
	claims := []paymentClaim{}
	rows, err := sqldbRead.Query("SELECT " + paymentClaimCols + ` FROM payment_claim c
		LEFT JOIN sofreh s ON s.id=c.sofreh_id
		ORDER BY CASE c.status WHEN 'pending' THEN 0 ELSE 1 END, c.created_at DESC LIMIT 200`)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			if c, err := scanPaymentClaim(rows); err == nil {
				claims = append(claims, *c)
			}
		}
	}
	pending := 0
	for _, c := range claims {
		if c.Status == "pending" {
			pending++
		}
	}
	noStoreJSON(w, map[string]any{"claims": claims, "pending": pending})
}

// POST /api/admin/payment-claims {id, action: approve|reject}
func handleAdminPaymentClaimAction(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	body, _, _ := decodeJSONCapped(r, maxJSONBody)
	id, _ := body["id"].(string)
	action, _ := body["action"].(string)
	paymentClaimMu.Lock()
	defer paymentClaimMu.Unlock()
	c := getPaymentClaim(id)
	if c == nil || c.Status != "pending" {
		bad(w, "درخواست پیدا نشد یا قبلاً تصمیم گرفته شده.", 409)
		return
	}
	if action == "reject" {
		res, _ := sqldb.Exec("UPDATE payment_claim SET status='rejected', decided_at=? WHERE id=? AND status='pending'",
			nowMs(), id)
		if n, _ := res.RowsAffected(); n != 1 {
			bad(w, "درخواست پیدا نشد یا قبلاً تصمیم گرفته شده.", 409)
			return
		}
		if c.OrderID != "" {
			_, _ = sqldb.Exec(`UPDATE paid_order SET status='rejected' WHERE id=?
				AND status IN ('pending','claimed','manual_review')`, c.OrderID)
		}
		writeJSON(w, 200, map[string]any{"ok": true, "claim": getPaymentClaim(id)})
		return
	}
	if action != "approve" {
		bad(w, "عملیات نامعتبره.", 400)
		return
	}
	if !approvePaymentClaim(c) {
		bad(w, "سفارش این درخواست قابل تأیید نیست.", 409)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "claim": getPaymentClaim(id)})
}
