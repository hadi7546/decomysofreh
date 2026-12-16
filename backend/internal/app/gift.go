package app

import (
	"database/sql"
	"net/http"
	"strings"
)

// Admin gift links for paid items. Hadi creates a one-time link for one
// paid kind (chocolate قندون, flowerpot گل, pinecone انار طلایی) from the
// admin paid page and sends it to someone. Whoever opens the link picks
// any sofreh and places that item there without paying. One gift = one
// item = one placement. The placed item carries item.gift_id so admin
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
}

func listGiftLinks() []giftLink {
	out := []giftLink{}
	rows, err := sqldbRead.Query(`SELECT g.id, g.token, g.kind, g.note, g.created_at, g.revoked_at, g.used_at,
		COALESCE(g.placed_guest, ''), COALESCE(r.id, s.id, ''), COALESCE(r.name, s.name, ''),
		CASE WHEN g.used_at IS NOT NULL AND i.id IS NULL THEN 1 ELSE 0 END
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
		var revoked, used sql.NullInt64
		var gone int
		if rows.Scan(&g.ID, &g.Token, &g.Kind, &g.Note, &g.CreatedAt, &revoked, &used, &g.PlacedGuest, &g.SofrehID, &g.SofrehName, &gone) != nil {
			continue
		}
		g.Status = "open"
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
	if _, ok := paidItemPrices()[kind]; !ok {
		bad(w, "فقط قندون، گل یا انار طلایی رو می‌شه هدیه داد.", 400)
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
	ID     string
	Kind   string
	Status string
}

func lookupGift(token string) *giftState {
	if token == "" || len(token) > 64 {
		return nil
	}
	var g giftState
	var revoked, used sql.NullInt64
	if sqldbRead.QueryRow("SELECT id, kind, revoked_at, used_at FROM gift_link WHERE token=?", token).Scan(&g.ID, &g.Kind, &revoked, &used) != nil {
		return nil
	}
	g.Status = "open"
	if used.Valid {
		g.Status = "used"
	} else if revoked.Valid {
		g.Status = "revoked"
	}
	return &g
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
	writeJSON(w, 200, map[string]any{"kind": g.Kind, "status": g.Status})
}

func giftError(status string) string {
	switch status {
	case "used":
		return "این هدیه قبلاً روی یه سفره چیده شده."
	case "revoked":
		return "این لینک هدیه لغو شده."
	}
	return "این لینک هدیه معتبر نیست."
}

// consumeGift marks the gift used by a placed item. Called inside
// placementMu after the item insert.
func consumeGift(giftID, itemID, sofrehID, guest string) bool {
	res, err := sqldb.Exec("UPDATE gift_link SET used_at=?, item_id=?, sofreh_id=?, placed_guest=? WHERE id=? AND used_at IS NULL AND revoked_at IS NULL",
		nowMs(), itemID, sofrehID, guest, giftID)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n == 1
}
