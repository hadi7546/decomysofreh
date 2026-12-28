package app

import (
	"database/sql"
	"net/http"
	"strings"
)

// Admin gift links for paid items and the snow effect. Hadi creates a
// one-time link for one paid kind or for برف روی سفره (kind 'snow') from
// the admin gifts page and sends it to someone. Whoever opens an item
// link picks any sofreh and places that item there without paying; a
// snow link instead activates snow on the picked sofreh chain-wide.
// One gift = one use. The placed item carries item.gift_id so admin
// lists can tell gifts apart from paid purchases; gifts never create a
// paid_order, so order stats and revenue are untouched.

func ensureGiftSchema() {
	_, _ = sqldb.Exec(`CREATE TABLE IF NOT EXISTS gift_link (
		id TEXT PRIMARY KEY,
		token TEXT NOT NULL UNIQUE,
		kind TEXT NOT NULL,
		note TEXT NOT NULL DEFAULT '',
		created_at INTEGER NOT NULL,
		revoked_at INTEGER,
		used_at INTEGER,
		item_id TEXT,
		sofreh_id TEXT,
		placed_guest TEXT
	)`)
	_, _ = sqldb.Exec("ALTER TABLE item ADD COLUMN gift_id TEXT")
	// Dynamic gift links issued after a verified Plus purchase:
	// one row per order, token hashed at rest, bound to the order's
	// sofreh group, expiring. Admin-created links keep plaintext
	// token + any-sofreh behaviour (token_hashed=0, no order/target).
	_, _ = sqldb.Exec("ALTER TABLE gift_link ADD COLUMN order_id TEXT")
	_, _ = sqldb.Exec("ALTER TABLE gift_link ADD COLUMN target_group_id TEXT")
	_, _ = sqldb.Exec("ALTER TABLE gift_link ADD COLUMN expires_at INTEGER")
	_, _ = sqldb.Exec("ALTER TABLE gift_link ADD COLUMN token_hashed INTEGER NOT NULL DEFAULT 0")
	_, _ = sqldb.Exec("CREATE UNIQUE INDEX IF NOT EXISTS gift_link_order ON gift_link(order_id) WHERE order_id IS NOT NULL")
}

type giftLink struct {
	ID          string `json:"id"`
	Token       string `json:"token"`
	Kind        string `json:"kind"`
	Note        string `json:"note"`
	CreatedAt   int64  `json:"createdAt"`
	Status      string `json:"status"` // open | used | revoked
	UsedAt      *int64 `json:"usedAt,omitempty"`
	PlacedGuest string `json:"placedGuest,omitempty"`
	SofrehID    string `json:"sofrehId,omitempty"`
	SofrehName  string `json:"sofrehName,omitempty"`
	ItemGone    bool   `json:"itemGone,omitempty"`
	OrderID     string `json:"orderId,omitempty"`
	ExpiresAt   *int64 `json:"expiresAt,omitempty"`
}

func listGiftLinks() []giftLink {
	out := []giftLink{}
	rows, err := sqldbRead.Query(`SELECT g.id, g.token, g.kind, g.note, g.created_at, g.revoked_at, g.used_at,
		COALESCE(g.placed_guest, ''), COALESCE(r.id, s.id, ''), COALESCE(r.name, s.name, ''), COALESCE(g.order_id,''), g.expires_at, g.token_hashed,
		CASE WHEN g.used_at IS NOT NULL AND g.kind NOT IN ('snow','cat') AND i.id IS NULL THEN 1 ELSE 0 END
		FROM gift_link g
		LEFT JOIN sofreh s ON s.id = g.sofreh_id
		LEFT JOIN sofreh r ON r.id = s.group_id
		LEFT JOIN item i ON i.id = g.item_id
		ORDER BY g.created_at DESC LIMIT 300`)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var g giftLink
		var revoked, used, expires sql.NullInt64
		var gone, hashed int
		if rows.Scan(&g.ID, &g.Token, &g.Kind, &g.Note, &g.CreatedAt, &revoked, &used, &g.PlacedGuest, &g.SofrehID, &g.SofrehName, &g.OrderID, &expires, &hashed, &gone) != nil {
			continue
		}
		if hashed != 0 {
			g.Token = "" // hashed at rest; admin sees status, never the link
		}
		if expires.Valid {
			v := expires.Int64
			g.ExpiresAt = &v
		}
		g.Status = "open"
		if expires.Valid && expires.Int64 < nowMs() && !used.Valid && !revoked.Valid {
			g.Status = "expired"
		}
		if used.Valid {
			g.Status = "used"
			v := used.Int64
			g.UsedAt = &v
			g.ItemGone = gone != 0
		} else if revoked.Valid {
			g.Status = "revoked"
		}
		out = append(out, g)
	}
	return out
}

// GET /api/admin/gifts : every gift link, newest first (admin only).
func handleAdminGiftList(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	noStoreJSON(w, map[string]any{"gifts": listGiftLinks()})
}

// POST /api/admin/gifts {kind, note}
func handleAdminGiftCreate(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	body, _, _ := decodeJSONCapped(r, maxJSONBody)
	kind, _ := body["kind"].(string)
	if _, ok := paidItemPrices()[kind]; !ok && kind != snowKind && kind != catKind {
		bad(w, "فقط چیدنی‌های پولی و آراستنی‌ها رو می‌شه هدیه داد.", 400)
		return
	}
	note, _ := body["note"].(string)
	note = strings.TrimSpace(note)
	if len([]rune(note)) > 60 {
		note = string([]rune(note)[:60])
	}
	id, token := newID(), newHex(12)
	if _, err := sqldb.Exec("INSERT INTO gift_link (id, token, kind, note, created_at) VALUES (?, ?, ?, ?, ?)", id, token, kind, note, nowMs()); err != nil {
		w.WriteHeader(500)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "gift": giftLink{ID: id, Token: token, Kind: kind, Note: note, CreatedAt: nowMs(), Status: "open"}, "gifts": listGiftLinks()})
}

// POST /api/admin/gifts/{id}/revoke : cancel an unused gift link.
func handleAdminGiftRevoke(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	res, err := sqldb.Exec("UPDATE gift_link SET revoked_at=? WHERE id=? AND used_at IS NULL AND revoked_at IS NULL", nowMs(), r.PathValue("id"))
	if err != nil {
		w.WriteHeader(500)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		bad(w, "این هدیه دیگه قابل لغو نیست.", 409)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "gifts": listGiftLinks()})
}

type giftState struct {
	ID            string
	Kind          string
	Status        string // open | used | revoked | expired
	OrderID       string
	TargetGroupID string
	ExpiresAt     *int64
}

func lookupGift(token string) *giftState {
	if token == "" || len(token) > 128 {
		return nil
	}
	var g giftState
	var revoked, used, expires sql.NullInt64
	// Admin links store the token; purchase gift links store only
	// its hash, so a DB leak never leaks a usable link.
	err := sqldbRead.QueryRow(`SELECT id, kind, revoked_at, used_at,
		COALESCE(order_id,''), COALESCE(target_group_id,''), expires_at
		FROM gift_link WHERE (token_hashed=0 AND token=?) OR (token_hashed=1 AND token=?)`,
		token, hashToken(token)).Scan(&g.ID, &g.Kind, &revoked, &used, &g.OrderID, &g.TargetGroupID, &expires)
	if err != nil {
		return nil
	}
	if expires.Valid {
		v := expires.Int64
		g.ExpiresAt = &v
	}
	g.Status = "open"
	if used.Valid {
		g.Status = "used"
	} else if revoked.Valid {
		g.Status = "revoked"
	} else if expires.Valid && expires.Int64 < nowMs() {
		g.Status = "expired"
	}
	return &g
}

// giftLinkTTLms: a bought gift stays placeable well past Yalda night.
const giftLinkTTLms = 30 * 24 * 60 * 60 * 1000

// issueGiftLinkForOrder mints the dynamic, single-use gift link for a
// verified paid order: unique token per order, hashed at rest, bound
// to the order's item and sofreh group. Re-issuing rotates the token
// (the previous link stops working); a redeemed/used order gets none.
// Returns the plaintext token, shown to the buyer exactly here.
func issueGiftLinkForOrder(orderID string) (string, *int64, bool) {
	var kind, groupID, status string
	if sqldbRead.QueryRow("SELECT kind, group_id, status FROM paid_order WHERE id=?",
		orderID).Scan(&kind, &groupID, &status) != nil || status != "verified" {
		return "", nil, false
	}
	now := nowMs()
	expires := now + giftLinkTTLms
	token := newToken()
	// Rotate in place when a link row already exists for this order
	// and is still unused; otherwise insert the one row.
	res, err := sqldb.Exec(`UPDATE gift_link SET token=?, token_hashed=1, kind=?,
		target_group_id=?, expires_at=?, revoked_at=NULL
		WHERE order_id=? AND used_at IS NULL`,
		hashToken(token), kind, groupID, expires, orderID)
	if err == nil {
		if n, _ := res.RowsAffected(); n == 1 {
			return token, &expires, true
		}
	}
	if _, err := sqldb.Exec(`INSERT INTO gift_link
		(id, token, kind, note, created_at, order_id, target_group_id, expires_at, token_hashed)
		VALUES (?, ?, ?, '', ?, ?, ?, ?, 1)`,
		newID(), hashToken(token), kind, now, orderID, groupID, expires); err != nil {
		return "", nil, false
	}
	return token, &expires, true
}

// giftLinkStatusForOrder reports open/used/revoked/expired/none for
// the buyer sheet and admin, without exposing the token.
func giftLinkStatusForOrder(orderID string) string {
	var used, revoked, expires sql.NullInt64
	if sqldbRead.QueryRow("SELECT used_at, revoked_at, expires_at FROM gift_link WHERE order_id=?",
		orderID).Scan(&used, &revoked, &expires) != nil {
		return "none"
	}
	switch {
	case used.Valid:
		return "used"
	case revoked.Valid:
		return "revoked"
	case expires.Valid && expires.Int64 < nowMs():
		return "expired"
	default:
		return "open"
	}
}

// GET /api/gift/{token}: public status for the gift page.
func handleGiftStatus(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "gift", 60, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	g := lookupGift(r.PathValue("token"))
	if g == nil {
		bad(w, "این لینک هدیه معتبر نیست.", 404)
		return
	}
	out := map[string]any{"kind": g.Kind, "status": g.Status}
	if g.ExpiresAt != nil {
		out["expiresAt"] = *g.ExpiresAt
	}
	if g.TargetGroupID != "" {
		// Purchase gift: bound to one sofreh, holder goes straight there.
		out["sofrehId"] = g.TargetGroupID
		if s := getSofreh(g.TargetGroupID); s != nil {
			out["sofrehName"] = s.Name
		}
	}
	writeJSON(w, 200, out)
}

// POST /api/gift/{token}/redeem {sofrehId}: spend a snow gift link on
// one sofreh, activating برف روی سفره chain-wide. Item gifts redeem by
// placement instead and are rejected here. A sofreh that already has
// snow does not burn the gift.
func handleGiftRedeem(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "gift-redeem", 30, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	g := lookupGift(r.PathValue("token"))
	if g == nil || g.Status != "open" {
		st := "missing"
		if g != nil {
			st = g.Status
		}
		bad(w, giftError(st), 410)
		return
	}
	if g.Kind != snowKind && g.Kind != catKind {
		bad(w, "این هدیه یه چیدنیه؛ روی سفره بچینش.", 400)
		return
	}
	body, _, _ := decodeJSONCapped(r, maxJSONBody)
	sofrehID, _ := body["sofrehId"].(string)
	sofreh := getSofreh(sofrehID)
	if sofreh == nil {
		bad(w, "این سفره پیدا نشد. لینک سفره رو دوباره چک کن.", 404)
		return
	}
	if sofreh.Language == "en" {
		bad(w, "آراستنی‌ها فعلاً برای سفره‌های فارسی‌ان.", 403)
		return
	}
	groupID := groupIDOf(sofrehID)
	if groupID == "" {
		groupID = sofrehID
	}
	if g.TargetGroupID != "" && g.TargetGroupID != groupID {
		bad(w, "این لینک هدیه برای یه سفره‌ی دیگه‌ست.", 403)
		return
	}
	already := sofreh.SnowPaid
	if g.Kind == catKind {
		already = sofreh.CatPaid
	}
	if already {
		bad(w, "این آراستنی روی این سفره از قبل فعاله؛ هدیه‌ت رو نگه دار برای یه سفره‌ی دیگه.", 409)
		return
	}
	tx, err := sqldb.Begin()
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	res, err := tx.Exec(`UPDATE gift_link SET used_at=?, sofreh_id=?, placed_guest=?
		WHERE id=? AND used_at IS NULL AND revoked_at IS NULL
		AND (expires_at IS NULL OR expires_at >= ?)`,
		nowMs(), groupID, sofreh.Name, g.ID, nowMs())
	if err != nil {
		w.WriteHeader(500)
		return
	}
	if n, _ := res.RowsAffected(); n != 1 {
		bad(w, giftError("used"), 410)
		return
	}
	activate := "UPDATE sofreh SET snow_paid=1, snow_enabled=1 WHERE (group_id=? OR id=?) AND deleted_at IS NULL"
	if g.Kind == catKind {
		activate = "UPDATE sofreh SET cat_paid=1, cat=1 WHERE (group_id=? OR id=?) AND deleted_at IS NULL"
	}
	if _, err := tx.Exec(activate, groupID, groupID); err != nil {
		w.WriteHeader(500)
		return
	}
	if err := tx.Commit(); err != nil {
		w.WriteHeader(500)
		return
	}
	boardCacheBust(groupID)
	// A purchase gift link spends its order too, exactly once.
	_, _ = sqldb.Exec(`UPDATE paid_order SET status='redeemed', redeemed_at=?
		WHERE id=(SELECT order_id FROM gift_link WHERE id=?) AND status='verified'`, nowMs(), g.ID)
	writeJSON(w, 200, map[string]any{"ok": true, "sofrehId": groupID, "sofrehName": sofreh.Name, "kind": g.Kind})
}

func giftError(status string) string {
	switch status {
	case "used":
		return "این هدیه قبلاً استفاده شده."
	case "revoked":
		return "این لینک هدیه لغو شده."
	case "expired":
		return "مهلت این لینک هدیه تموم شده."
	}
	return "این لینک هدیه معتبر نیست."
}

// consumeGift marks the gift used by a placed item. Called inside
// placementMu after the item insert.
func consumeGift(giftID, itemID, sofrehID, guest string) bool {
	res, err := sqldb.Exec(`UPDATE gift_link SET used_at=?, item_id=?, sofreh_id=?, placed_guest=?
		WHERE id=? AND used_at IS NULL AND revoked_at IS NULL
		AND (expires_at IS NULL OR expires_at >= ?)`,
		nowMs(), itemID, sofrehID, guest, giftID, nowMs())
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	if n != 1 {
		return false
	}
	// A purchase gift link spends its order too, exactly once.
	_, _ = sqldb.Exec(`UPDATE paid_order SET status='redeemed', redeemed_at=?, item_id=?
		WHERE id=(SELECT order_id FROM gift_link WHERE id=?) AND status='verified'`,
		nowMs(), itemID, giftID)
	return true
}
