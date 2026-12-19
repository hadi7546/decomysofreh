package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
)

// Keep message history out of the inbox. The contact_message_ticket index
// supports both the last-message lookup and its rowid tie breaker.
// orders=true lists only product-order tickets; orders=false lists
// general messages only. The two admin sections never mix.
func inboxPage(ctx context.Context, term string, unread, orders bool, limit, offset int) ([]ContactMessage, error) {
	ids := []string{}
	for id, hide := range hidden {
		if hide {
			ids = append(ids, id)
		}
	}
	excluded, _ := json.Marshal(ids)
	// Keep both arms indexable. An OR here encourages SQLite to walk the
	// board creation index for every ticket without a linked username.
	const linked = `id IN (
		SELECT id FROM sofreh WHERE page=0 AND creator_hash=contact.sender_hash
		UNION SELECT id FROM sofreh WHERE id=contact.sofreh_id AND page=0
	) AND id NOT IN (SELECT value FROM json_each(?1))`
	args := []any{string(excluded)}
	where := "archived_at IS NULL"
	if unread {
		where += " AND read=0"
	}
	if orders {
		where += " AND (" + orderRelatedExpr + ")"
	} else {
		where += " AND NOT (" + orderRelatedExpr + ")"
	}
	if q := strings.TrimPrefix(strings.TrimSpace(term), "@"); q != "" {
		args = append(args, q)
		where += ` AND (instr(lower(contact),lower(?2)) OR instr(lower(telegram),lower(?2))
 OR instr(lower(message),lower(?2)) OR instr(lower(reply),lower(?2))
 OR instr(lower('#'||substr(sender_hash,1,8)),lower(?2))
 OR EXISTS (SELECT 1 FROM contact_message m WHERE m.contact_id=contact.id AND instr(lower(m.message),lower(?2)))
 OR EXISTS (SELECT 1 FROM sofreh WHERE ` + linked + ` AND (instr(lower(name),lower(?2)) OR instr(lower(username),lower(?2)))))`
	}
	rows, err := sqldbRead.QueryContext(ctx, `SELECT `+contactCols+`,
 (SELECT username FROM sofreh WHERE `+linked+` AND username IS NOT NULL ORDER BY created_at DESC LIMIT 1),
 (SELECT substr(message,1,160) FROM contact_message WHERE contact_id=contact.id ORDER BY created_at DESC,rowid DESC LIMIT 1)
 FROM contact WHERE `+where+`
 ORDER BY COALESCE((SELECT MAX(created_at) FROM contact_message WHERE contact_id=contact.id),created_at) DESC,id DESC LIMIT ? OFFSET ?`, append(args, limit, offset)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ContactMessage{}
	for rows.Next() {
		var username, preview *string
		c, err := scanContact(func(dest ...any) error { return rows.Scan(append(dest, &username, &preview)...) })
		if err != nil {
			return nil, err
		}
		c.Username = username
		c.Preview = preview
		c.Thread = []TicketMessage{}
		out = append(out, c)
	}
	return out, rows.Err()
}

func handleInbox(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	if adminRateLimited(w, r, "admin-more") {
		return
	}
	q := r.URL.Query()
	if q.Has("id") {
		c, err := scanContact(sqldbRead.QueryRowContext(r.Context(), "SELECT "+contactCols+" FROM contact WHERE id=? AND archived_at IS NULL", q.Get("id")).Scan)
		if errors.Is(err, sql.ErrNoRows) {
			w.WriteHeader(404)
			return
		}
		if err != nil {
			w.WriteHeader(500)
			return
		}
		list := []ContactMessage{c}
		linkContactSofrehs(list)
		list[0].Thread = threadFor(c.ID)
		noStoreJSON(w, list[0])
		return
	}
	offset, err := strconv.Atoi(q.Get("offset"))
	if (q.Has("offset") && err != nil) || offset < 0 || len(q.Get("q")) > 512 {
		w.WriteHeader(400)
		return
	}
	rows, err := inboxPage(r.Context(), q.Get("q"), q.Get("unread") == "1", q.Get("order") == "1", 31, offset)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	noStoreJSON(w, map[string]any{"rows": rows[:min(len(rows), 30)], "more": len(rows) > 30})
}
