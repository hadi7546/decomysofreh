package app

import (
	"database/sql"
	"net/http"
	"strings"
)

// Group gift campaign: admin stocks a fixed pool of paid items and snow (e.g.
// 6 gifts), shares /group-gift/<code>, and each browser that taps the
// button atomically claims one random slot and receives a normal
// single-use gift link. One claim per browser (guest cookie hash).

func ensureGroupGiftSchema() {
	_, _ = sqldb.Exec(`CREATE TABLE IF NOT EXISTS group_gift_campaign (
		id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, title TEXT NOT NULL DEFAULT '',
		created_at INTEGER NOT NULL, closed_at INTEGER)`)
	_, _ = sqldb.Exec(`CREATE TABLE IF NOT EXISTS group_gift_slot (
		id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, kind TEXT NOT NULL,
		claimed_at INTEGER, guest_hash TEXT, gift_id TEXT)`)
	_, _ = sqldb.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS group_gift_one_per_browser
		ON group_gift_slot(campaign_id, guest_hash) WHERE guest_hash IS NOT NULL`)
	_, _ = sqldb.Exec(`CREATE INDEX IF NOT EXISTS group_gift_slots_campaign
		ON group_gift_slot(campaign_id, claimed_at)`)
}

type groupGiftCampaign struct {
	ID        string         `json:"id"`
	Code      string         `json:"code"`
	Title     string         `json:"title"`
	CreatedAt int64          `json:"createdAt"`
	Closed    bool           `json:"closed"`
	Total     int            `json:"total"`
	Claimed   int            `json:"claimed"`
	Remaining int            `json:"remaining"`
	Kinds     map[string]int `json:"kinds"`
}

func listGroupGiftCampaigns() []groupGiftCampaign {
	out := []groupGiftCampaign{}
	rows, err := sqldbRead.Query(`WITH recent AS (
 SELECT id,code,title,created_at,closed_at FROM group_gift_campaign ORDER BY created_at DESC,id DESC LIMIT 100
 )
 SELECT c.id,c.code,c.title,c.created_at,c.closed_at,COALESCE(s.kind,''),COUNT(s.id),COUNT(s.claimed_at)
 FROM recent c LEFT JOIN group_gift_slot s ON s.campaign_id=c.id
 GROUP BY c.id,s.kind ORDER BY c.created_at DESC,c.id DESC`)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var c groupGiftCampaign
		var closed sql.NullInt64
		var kind string
		var total, claimed int
		if rows.Scan(&c.ID, &c.Code, &c.Title, &c.CreatedAt, &closed, &kind, &total, &claimed) != nil {
			continue
		}
		if len(out) == 0 || out[len(out)-1].ID != c.ID {
			c.Closed = closed.Valid
			c.Kinds = map[string]int{}
			out = append(out, c)
		}
		campaign := &out[len(out)-1]
		if total > 0 {
			campaign.Kinds[kind] = total
		}
		campaign.Total += total
		campaign.Claimed += claimed
		campaign.Remaining += total - claimed
	}
	return out
}

func handleAdminGroupGiftList(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}

	noStoreJSON(w, map[string]any{"campaigns": listGroupGiftCampaigns()})
}

// POST /api/admin/group-gifts {title, items:{kind:count}}
func handleAdminGroupGiftCreate(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}

	body, _, _ := decodeJSONCapped(r, maxJSONBody)
	title, _ := body["title"].(string)
	title = strings.TrimSpace(title)
	if len([]rune(title)) > 80 {
		title = string([]rune(title)[:80])
	}
	items, _ := body["items"].(map[string]any)
	total := 0
	counts := map[string]int{}
	for kind, raw := range items {
		if _, ok := paidItemPrices()[kind]; !ok && kind != snowKind && kind != catKind {
			bad(w, "فقط چیدنی‌های پولی و آراستنی‌ها رو می‌شه تو هدیه گروهی گذاشت.", 400)
			return
		}
		n := int(raw.(float64))
		if n < 0 || n > 100 {
			bad(w, "تعداد هر هدیه باید بین صفر تا ۱۰۰ باشه.", 400)
			return
		}
		counts[kind] = n
		total += n
	}
	if total == 0 || total > 500 {
		bad(w, "مجموع هدیه‌ها باید بین ۱ تا ۵۰۰ باشه.", 400)
		return
	}
	id, code := newID(), newHex(6)
	tx, err := sqldb.Begin()
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	if _, err := tx.Exec("INSERT INTO group_gift_campaign (id,code,title,created_at) VALUES (?,?,?,?)", id, code, title, nowMs()); err != nil {
		w.WriteHeader(500)
		return
	}
	for kind, n := range counts {
		for i := 0; i < n; i++ {
			if _, err := tx.Exec("INSERT INTO group_gift_slot (id,campaign_id,kind) VALUES (?,?,?)", newID(), id, kind); err != nil {
				w.WriteHeader(500)
				return
			}
		}
	}
	if tx.Commit() != nil {
		w.WriteHeader(500)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "campaigns": listGroupGiftCampaigns()})
}

func handleAdminGroupGiftClose(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}

	res, err := sqldb.Exec("UPDATE group_gift_campaign SET closed_at=? WHERE id=? AND closed_at IS NULL", nowMs(), r.PathValue("id"))
	if err != nil {
		w.WriteHeader(500)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		bad(w, "این هدیه گروهی قبلاً بسته شده.", 409)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true, "campaigns": listGroupGiftCampaigns()})
}

func groupGiftPublic(code, guestHash string) (map[string]any, int) {
	var id, title string
	var closed sql.NullInt64
	if sqldbRead.QueryRow("SELECT id,title,closed_at FROM group_gift_campaign WHERE code=?", code).Scan(&id, &title, &closed) != nil {
		return nil, 404
	}
	var total, claimed int
	_ = sqldbRead.QueryRow("SELECT COUNT(*),COALESCE(SUM(CASE WHEN claimed_at IS NOT NULL THEN 1 ELSE 0 END),0) FROM group_gift_slot WHERE campaign_id=?", id).Scan(&total, &claimed)
	out := map[string]any{"title": title, "total": total, "claimed": claimed, "remaining": total - claimed, "closed": closed.Valid}
	if guestHash != "" {
		var kind, token string
		if sqldbRead.QueryRow(`SELECT s.kind,g.token FROM group_gift_slot s JOIN gift_link g ON g.id=s.gift_id
			WHERE s.campaign_id=? AND s.guest_hash=?`, id, guestHash).Scan(&kind, &token) == nil {
			out["mine"] = map[string]any{"kind": kind, "giftLink": "/gift/" + token}
		}
	}
	return out, 200
}

func handleGroupGiftStatus(w http.ResponseWriter, r *http.Request) {
	guestHash := ""
	if guest := readCookie(r, guestCookie); guest != "" {
		guestHash = hashToken(guest)
	}
	out, status := groupGiftPublic(r.PathValue("code"), guestHash)
	if out == nil {
		bad(w, "این هدیه گروهی پیدا نشد.", status)
		return
	}
	noStoreJSON(w, out)
}

// POST /api/group-gift/{code}/claim : atomic random claim, one per browser.
func handleGroupGiftClaim(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "group-gift", 30, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}

	guest, minted := guestID(r)
	guestHash := hashToken(guest)
	code := r.PathValue("code")
	tx, err := sqldb.Begin()
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	if _, err := tx.Exec("UPDATE group_gift_campaign SET title=title WHERE code=?", code); err != nil {
		w.WriteHeader(500)
		return
	}
	var campaignID, title string
	var closed sql.NullInt64
	if tx.QueryRow("SELECT id,title,closed_at FROM group_gift_campaign WHERE code=?", code).Scan(&campaignID, &title, &closed) != nil {
		bad(w, "این هدیه گروهی پیدا نشد.", 404)
		return
	}
	// Repeat tap returns the same gift, never a second slot.
	var kind, token string
	if tx.QueryRow(`SELECT s.kind,g.token FROM group_gift_slot s JOIN gift_link g ON g.id=s.gift_id
		WHERE s.campaign_id=? AND s.guest_hash=?`, campaignID, guestHash).Scan(&kind, &token) == nil {
		_ = tx.Rollback()
		if minted {
			setCookie(w, guestCookie, guest, guestMaxAge)
		}
		out, _ := groupGiftPublic(code, guestHash)
		out["kind"] = kind
		out["giftLink"] = "/gift/" + token
		noStoreJSON(w, out)
		return
	}
	if closed.Valid {
		bad(w, "این هدیه گروهی بسته شده.", 409)
		return
	}
	var slotID string
	if tx.QueryRow(`SELECT id,kind FROM group_gift_slot
		WHERE campaign_id=? AND claimed_at IS NULL ORDER BY RANDOM() LIMIT 1`, campaignID).Scan(&slotID, &kind) != nil {
		bad(w, "ظرفیت این هدیه گروهی تموم شده.", 409)
		return
	}
	giftID, giftToken := newID(), newToken()
	if _, err := tx.Exec("INSERT INTO gift_link (id,token,kind,note,created_at,expires_at,token_hashed) VALUES (?,?,?, ?,?,?,0)",
		giftID, giftToken, kind, "هدیه گروهی", nowMs(), nowMs()+giftLinkTTLms); err != nil {
		w.WriteHeader(500)
		return
	}
	res, err := tx.Exec(`UPDATE group_gift_slot SET claimed_at=?,guest_hash=?,gift_id=?
		WHERE id=? AND claimed_at IS NULL`, nowMs(), guestHash, giftID, slotID)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	if n, _ := res.RowsAffected(); n != 1 {
		bad(w, "ظرفیت این هدیه گروهی تموم شده.", 409)
		return
	}
	if tx.Commit() != nil {
		w.WriteHeader(500)
		return
	}
	if minted {
		setCookie(w, guestCookie, guest, guestMaxAge)
	}
	out, _ := groupGiftPublic(code, guestHash)
	out["kind"] = kind
	out["giftLink"] = "/gift/" + giftToken
	noStoreJSON(w, out)
}
