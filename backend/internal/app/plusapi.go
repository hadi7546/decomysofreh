package app

// Daramet Plus API layer (our side). Daramet has no official Plus
// sales API and its terms forbid scraping the panel, so this is the
// documented internal API: admin imports Plus sales (JSON or CSV),
// and payment claims / gift orders auto-match by email, item and
// amount. One sale verifies exactly one claim/order, atomically.
//
//	POST /api/admin/plus-sales/import
//	  {sales:[{ref,productId,kind,amount,email,purchasedAt}]}
//	  or {csv:"ref,email,amount,kind,productId\n..."}
//	  -> {ok, imported, matched, claimsApproved}
//	GET  /api/admin/plus-sales  -> imported sales list
//	POST /api/payment-claims {email,...} auto-approves when an
//	  unmatched imported sale matches email + kind + amount floor.

import (
	"encoding/csv"
	"net/http"
	"strconv"
	"strings"
)

type plusSaleIn struct {
	Ref, ProductID, Kind, Email string
	Amount                      int64
	PurchasedAt                 any
}

func parsePlusSalesCSV(text string) ([]plusSaleIn, bool) {
	r := csv.NewReader(strings.NewReader(text))
	r.TrimLeadingSpace = true
	rows, err := r.ReadAll()
	if err != nil || len(rows) == 0 || len(rows) > 500 {
		return nil, false
	}
	out := []plusSaleIn{}
	for i, row := range rows {
		if len(row) < 3 {
			return nil, false
		}
		// Optional header row.
		if i == 0 && strings.EqualFold(strings.TrimSpace(row[0]), "ref") {
			continue
		}
		amt, err := strconv.ParseInt(strings.NewReplacer(",", "", "٬", "", " ", "").Replace(strings.TrimSpace(row[2])), 10, 64)
		if err != nil || amt <= 0 || strings.TrimSpace(row[0]) == "" {
			return nil, false
		}
		s := plusSaleIn{Ref: strings.TrimSpace(row[0]), Email: strings.TrimSpace(row[1]), Amount: amt}
		if len(row) > 3 {
			s.Kind = strings.TrimSpace(row[3])
		}
		if len(row) > 4 {
			s.ProductID = strings.TrimSpace(row[4])
		}
		out = append(out, s)
	}
	return out, len(out) > 0
}

func importPlusSales(sales []plusSaleIn) (int, bool) {
	for _, s := range sales {
		if s.Ref == "" || len(s.Ref) > 200 || s.Amount <= 0 {
			return 0, false
		}
		if s.Kind != "" {
			if _, paid := paidItemPrices()[s.Kind]; !paid {
				return 0, false
			}
		}
		if _, err := sqldb.Exec(`INSERT INTO plus_sale
			(id, daramet_ref, product_id, kind, amount, buyer_email_hash, purchased_at, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(daramet_ref) DO UPDATE SET
				product_id=excluded.product_id, kind=excluded.kind,
				amount=excluded.amount, buyer_email_hash=excluded.buyer_email_hash,
				purchased_at=excluded.purchased_at
			WHERE plus_sale.matched_order_id IS NULL`,
			newID(), s.Ref, s.ProductID, s.Kind, s.Amount,
			emailHash(s.Email), s.PurchasedAt, nowMs()); err != nil {
			return 0, false
		}
	}
	return len(sales), true
}

// approvePaymentClaim verifies the claim's order / mints its gift
// link and marks it approved. Shared by admin action + auto-match.
func approvePaymentClaim(c *paymentClaim) bool {
	if c == nil || c.Status != "pending" {
		return false
	}
	// Re-read under the caller's lock (admin action) or fresh here
	// (auto-match): a claim decided in between must not mint twice.
	if fresh := getPaymentClaim(c.ID); fresh == nil || fresh.Status != "pending" {
		return false
	} else {
		c = fresh
	}
	giftToken := ""
	if c.OrderID != "" {
		res, err := sqldb.Exec(`UPDATE paid_order SET status='verified',
			claimed_at=COALESCE(claimed_at,?) WHERE id=?
			AND status IN ('pending','claimed','manual_review','rejected','expired')`,
			nowMs(), c.OrderID)
		if err != nil {
			return false
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return false
		}
		if token, _, ok := issueGiftLinkForOrder(c.OrderID); ok {
			giftToken = token
		}
	} else if c.Kind != "" {
		ensureGiftSchema()
		giftToken = newHex(16)
		if _, err := sqldb.Exec(`INSERT INTO gift_link (id, token, kind, note, created_at)
			VALUES (?, ?, ?, ?, ?)`, newID(), giftToken, c.Kind, purchaseClaimNote(c), nowMs()); err != nil {
			return false
		}
	}
	res, err := sqldb.Exec("UPDATE payment_claim SET status='approved', gift_token=?, decided_at=? WHERE id=? AND status='pending'",
		giftToken, nowMs(), c.ID)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n == 1
}

// autoApproveClaims matches pending claims against unmatched
// imported Plus sales: same email hash, same kind (or sale kind
// empty), amount at/above the item price. Sale is claimed
// atomically via matched_order_id (claim id when no order).
func autoApproveClaims() int {
	ensurePaymentClaimSchema()
	rows, err := sqldbRead.Query("SELECT " + paymentClaimCols + ` FROM payment_claim c
		LEFT JOIN sofreh s ON s.id=c.sofreh_id WHERE c.status='pending' ORDER BY c.created_at LIMIT 200`)
	if err != nil {
		return 0
	}
	var claims []*paymentClaim
	for rows.Next() {
		if c, err := scanPaymentClaim(rows); err == nil {
			claims = append(claims, c)
		}
	}
	rows.Close()
	approved := 0
	for _, c := range claims {
		floor := int64(0)
		if c.Kind != "" {
			floor = paidItemPrices()[c.Kind]
		}
		var saleID string
		err := sqldbRead.QueryRow(`SELECT id FROM plus_sale
			WHERE matched_order_id IS NULL AND buyer_email_hash=?
			AND amount>=? AND (kind=? OR kind IS NULL OR kind='')
			ORDER BY created_at LIMIT 1`,
			emailHash(c.Email), floor, c.Kind).Scan(&saleID)
		if err != nil {
			continue
		}
		matchKey := c.OrderID
		if matchKey == "" {
			matchKey = "claim:" + c.ID
		}
		res, err := sqldb.Exec("UPDATE plus_sale SET matched_order_id=? WHERE id=? AND matched_order_id IS NULL", matchKey, saleID)
		if err != nil {
			continue
		}
		if n, _ := res.RowsAffected(); n != 1 {
			continue
		}
		if approvePaymentClaim(c) {
			approved++
		} else {
			_, _ = sqldb.Exec("UPDATE plus_sale SET matched_order_id=NULL WHERE id=? AND matched_order_id=?", saleID, matchKey)
		}
	}
	return approved
}

// GET /api/admin/plus-sales
func handleAdminPlusSales(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	type sale struct {
		Ref       string `json:"ref"`
		ProductID string `json:"productId,omitempty"`
		Kind      string `json:"kind,omitempty"`
		Amount    int64  `json:"amount"`
		Matched   bool   `json:"matched"`
		CreatedAt int64  `json:"createdAt"`
	}
	sales := []sale{}
	rows, err := sqldbRead.Query(`SELECT daramet_ref, COALESCE(product_id,''), COALESCE(kind,''),
		amount, matched_order_id IS NOT NULL, created_at FROM plus_sale ORDER BY created_at DESC LIMIT 200`)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var s sale
			var matched int
			if rows.Scan(&s.Ref, &s.ProductID, &s.Kind, &s.Amount, &matched, &s.CreatedAt) == nil {
				s.Matched = matched == 1
				sales = append(sales, s)
			}
		}
	}
	writeJSON(w, 200, map[string]any{"sales": sales})
}

func purchaseClaimNote(c *paymentClaim) string {
	if c.Name != "" {
		return "ثبت خرید: " + c.Name + " (" + c.Email + ")"
	}
	return "تأیید پرداخت: " + c.Email
}
