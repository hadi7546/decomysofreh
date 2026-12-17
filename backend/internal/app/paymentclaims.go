package app

import (
	"database/sql"
	"net/http"
	"regexp"
	"strings"
)

// Simple payment claims (Hadi, 2026-12-17): buyer returns from
// Daramet, enters ONLY their email and confirms they paid. Claim
// lands pending; Hadi approves/rejects on a separate admin page
// (تایید پرداخت). Approval verifies the attached order (when the
// return link carried order context) and issues the dynamic gift
// link, or mints a kind gift link when only the item is known.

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
		decided_at INTEGER
	)`)
}

type paymentClaim struct {
	ID        string `json:"id"`
	Email     string `json:"email"`
	Kind      string `json:"kind,omitempty"`
	SofrehID  string `json:"sofrehId,omitempty"`
	Sofreh    string `json:"sofrehName,omitempty"`
	OrderID   string `json:"orderId,omitempty"`
	Status    string `json:"status"`
	CreatedAt int64  `json:"createdAt"`
	DecidedAt *int64 `json:"decidedAt,omitempty"`
	giftToken string
}

const paymentClaimCols = `c.id, c.email, c.kind, c.sofreh_id, COALESCE(s.name,''), c.order_id,
	c.status, c.created_at, c.decided_at, c.gift_token`

func scanPaymentClaim(row interface{ Scan(...any) error }) (*paymentClaim, error) {
	var c paymentClaim
	var decided sql.NullInt64
	err := row.Scan(&c.ID, &c.Email, &c.Kind, &c.SofrehID, &c.Sofreh, &c.OrderID,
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
	writeJSON(w, 200, map[string]any{"claims": claims})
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
	c := getPaymentClaim(id)
	if c == nil || c.Status != "pending" {
		bad(w, "درخواست پیدا نشد یا قبلاً تصمیم گرفته شده.", 409)
		return
	}
	if action == "reject" {
		_, _ = sqldb.Exec("UPDATE payment_claim SET status='rejected', decided_at=? WHERE id=? AND status='pending'",
			nowMs(), id)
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
