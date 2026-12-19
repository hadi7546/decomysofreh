package app

import (
	"database/sql"
	"net/http"
)

// GET /api/admin/sofreh-data?id= : the same per-sofreh data the admin
// panel shows, for the admin-only overlay on guest/owner pages.
// Admin session required; anyone else gets an empty 404 and no data.
// Hashes (creator, sender, guest) never leave the server.
func handleAdminSofrehData(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	if adminRateLimited(w, r, "admin-sofreh-data") {
		return
	}
	id, _ := queryParam(r, "id")
	if id == "" || utf16Len(id) > 64 {
		w.WriteHeader(404)
		return
	}
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	var name, design string
	var createdAt int64
	var hideNames int
	var referrerID, creatorHash sql.NullString
	err := sqldbRead.QueryRow(
		"SELECT name, design, created_at, hide_names, referrer_id, creator_hash FROM sofreh WHERE (group_id = ? OR id = ?) AND page = 0 LIMIT 1",
		groupID, groupID).Scan(&name, &design, &createdAt, &hideNames, &referrerID, &creatorHash)
	if err != nil {
		w.WriteHeader(404)
		return
	}

	var pages, items, guests, voices, files, adminItems, reported int
	var lastItem sql.NullInt64
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM sofreh WHERE group_id = ? OR id = ?", groupID, groupID).Scan(&pages)
	_ = sqldbRead.QueryRow(`
		SELECT COUNT(*),
			COUNT(DISTINCT CASE WHEN i.admin_item = 0 THEN i.guest_hash END),
			COALESCE(SUM(i.audio_enc IS NOT NULL), 0),
			COALESCE(SUM(i.file_stored IS NOT NULL), 0),
			COALESCE(SUM(i.admin_item), 0),
			COALESCE(SUM(i.reported), 0),
			MAX(i.created_at)
		FROM item i JOIN sofreh s ON s.id = i.sofreh_id
		WHERE s.group_id = ? OR s.id = ?`, groupID, groupID).
		Scan(&items, &guests, &voices, &files, &adminItems, &reported, &lastItem)

	// Referral parent (page 0 of the referrer chain) and how many
	// logical sofrehs this one spawned, direct and total.
	var parent *map[string]any
	if referrerID.Valid && referrerID.String != "" {
		var pName string
		if sqldbRead.QueryRow("SELECT name FROM sofreh WHERE id = ? AND page = 0", referrerID.String).Scan(&pName) == nil {
			parent = &map[string]any{"id": referrerID.String, "name": pName}
		}
	}
	var children, descendants int
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM sofreh WHERE page = 0 AND referrer_id = ?", groupID).Scan(&children)
	childRows := childrenOf(sqldbRead, groupID)
	_ = sqldbRead.QueryRow(`
		WITH RECURSIVE tree(id) AS (
			SELECT id FROM sofreh WHERE page = 0 AND referrer_id = ?
			UNION
			SELECT s.id FROM sofreh s JOIN tree t ON s.referrer_id = t.id WHERE s.page = 0
		) SELECT COUNT(*) FROM tree`, groupID).Scan(&descendants)

	// Support messages tied to this sofreh, directly or from the same
	// browser that created it. Counts only; message text stays in the
	// admin panel.
	var supportTotal, supportUnread int
	_ = sqldbRead.QueryRow(`
		SELECT COUNT(*), COALESCE(SUM(read = 0), 0) FROM contact
		WHERE archived_at IS NULL AND ( sofreh_id IN (SELECT id FROM sofreh WHERE group_id = ? OR id = ?)
			OR (? IS NOT NULL AND sender_hash = ?))`,
		groupID, groupID, creatorHash, creatorHash).Scan(&supportTotal, &supportUnread)

	total, guestRows := guestsOfChain(id)
	if len(guestRows) > 50 {
		guestRows = guestRows[:50]
	}

	last := createdAt
	if lastItem.Valid && lastItem.Int64 > last {
		last = lastItem.Int64
	}
	rec := getRecovery(groupID)
	recoveryEmail := ""
	if rec != nil {
		recoveryEmail = maskEmail(rec.Email)
	}
	noStoreJSON(w, map[string]any{
		"id": groupID, "name": name, "design": design,
		"created_at": createdAt, "last": last,
		"hideNames": hideNames != 0,
		"pages":     pages, "items": items, "guests": guests,
		"voices": voices, "files": files, "adminItems": adminItems,
		"reported": reported,
		"parent":   parent, "children": children, "descendants": descendants,
		"childRows": childRows,
		"support":   map[string]any{"total": supportTotal, "unread": supportUnread},
		"guestRows": guestRows, "guestTotal": total,
		"recoveryEmail": recoveryEmail,
	})
}

// childrenOf lists the logical sofrehs created directly from this one
// (page 0, referrer_id = group), newest first, capped at 50; the
// total rides in the children count. Deleted children stay listed
// with deleted=true, matching the count above, which includes them.
// Uses the sofreh_referrer index; item counts use item_sofreh.
func childrenOf(db *sql.DB, groupID string) []map[string]any {
	out := []map[string]any{}
	rows, err := db.Query(`
		SELECT c.id, c.name, c.username, c.created_at, c.deleted_at,
			(SELECT COUNT(*) FROM item i JOIN sofreh s ON s.id = i.sofreh_id
				WHERE s.group_id = c.id OR s.id = c.id)
		FROM sofreh c
		WHERE c.page = 0 AND c.referrer_id = ?
		ORDER BY c.created_at DESC
		LIMIT 50`, groupID)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id, name string
		var username sql.NullString
		var createdAt int64
		var deletedAt sql.NullInt64
		var items int
		if rows.Scan(&id, &name, &username, &createdAt, &deletedAt, &items) != nil {
			continue
		}
		row := map[string]any{
			"id": id, "name": name, "created_at": createdAt,
			"items": items, "deleted": deletedAt.Valid,
		}
		if username.Valid && username.String != "" {
			row["username"] = username.String
		}
		out = append(out, row)
	}
	return out
}
