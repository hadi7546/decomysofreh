package app

import (
	"net/http"
	"strings"
)

// User-centric admin: a "user" is one browser (creator_hash, the same
// hash support messages carry as sender_hash). Their sofrehs, items
// received and support messages hang off that one identity.

type adminUser struct {
	ID        string   `json:"id"`
	Names     []string `json:"names"`
	Usernames []string `json:"usernames"`
	Sofrehs   int64    `json:"sofrehs"`
	Items     int64    `json:"items"`
	Voice     int64    `json:"voice"`
	Support   int64    `json:"support"`
	FirstAt   int64    `json:"firstAt"`
	LastAt    int64    `json:"lastAt"`
	Deleted   int64    `json:"deleted"`
}

// GET /api/admin/users?q=&limit=&offset=  |  ?id=<short hash> detail
func handleAdminUsers(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	if adminRateLimitedN(w, r, "admin-users", 600) {
		return
	}
	if id, _ := queryParam(r, "id"); id != "" {
		adminUserDetail(w, id)
		return
	}
	q, _ := queryParam(r, "q")
	q = truncateUTF16(strings.TrimSpace(q), 100)
	limit := int(adminLimit(r, 30))
	offset := int(adminOffset(r))
	where := "s.page = 0 AND s.creator_hash IS NOT NULL"
	args := []any{}
	if q != "" {
		where += " AND (instr(lower(s.name),lower(?))>0 OR instr(lower(s.username),lower(?))>0)"
		args = append(args, q, strings.TrimPrefix(q, "@"))
	}
	var total int64
	_ = sqldbRead.QueryRowContext(r.Context(), "SELECT COUNT(DISTINCT s.creator_hash) FROM sofreh s WHERE "+where, args...).Scan(&total)
	rows, err := sqldbRead.QueryContext(r.Context(), `
		SELECT substr(s.creator_hash,1,8),
		  group_concat(DISTINCT s.name), group_concat(DISTINCT s.username),
		  COUNT(DISTINCT s.group_id),
		  (SELECT COUNT(*) FROM item i JOIN sofreh p ON p.id=i.sofreh_id WHERE p.creator_hash=s.creator_hash),
		  (SELECT COUNT(*) FROM item i JOIN sofreh p ON p.id=i.sofreh_id WHERE p.creator_hash=s.creator_hash AND i.audio_enc IS NOT NULL),
		  (SELECT COUNT(*) FROM contact c WHERE c.sender_hash=s.creator_hash),
		  MIN(s.created_at), MAX(s.created_at),
		  SUM(CASE WHEN s.deleted_at IS NOT NULL THEN 1 ELSE 0 END)
		FROM sofreh s WHERE `+where+`
		GROUP BY s.creator_hash ORDER BY MAX(s.created_at) DESC, s.creator_hash LIMIT ? OFFSET ?`,
		append(args, limit, offset)...)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer rows.Close()
	users := []adminUser{}
	for rows.Next() {
		var u adminUser
		var names string
		var usernames *string
		if err := rows.Scan(&u.ID, &names, &usernames, &u.Sofrehs, &u.Items, &u.Voice, &u.Support, &u.FirstAt, &u.LastAt, &u.Deleted); err != nil {
			continue
		}
		u.Names = strings.Split(names, ",")
		if usernames != nil && *usernames != "" {
			u.Usernames = strings.Split(*usernames, ",")
		} else {
			u.Usernames = []string{}
		}
		users = append(users, u)
	}
	noStoreJSON(w, map[string]any{"total": total, "users": users})
}

func adminUserDetail(w http.ResponseWriter, short string) {
	var hash string
	err := sqldbRead.QueryRow("SELECT creator_hash FROM sofreh WHERE substr(creator_hash,1,8)=? LIMIT 1", short).Scan(&hash)
	if err != nil {
		bad(w, "کاربر پیدا نشد.", 404)
		return
	}
	type sof struct {
		ID        string  `json:"id"`
		Name      string  `json:"name"`
		Username  *string `json:"username"`
		CreatedAt int64   `json:"createdAt"`
		Deleted   bool    `json:"deleted"`
		Items     int64   `json:"items"`
		Voice     int64   `json:"voice"`
	}
	sofrehs := []sof{}
	rows, _ := sqldbRead.Query(`
		SELECT s.id, s.name, s.username, s.created_at, s.deleted_at IS NOT NULL,
		  (SELECT COUNT(*) FROM item i JOIN sofreh p ON p.group_id=s.group_id WHERE i.sofreh_id=p.id),
		  (SELECT COUNT(*) FROM item i JOIN sofreh p ON p.group_id=s.group_id WHERE i.sofreh_id=p.id AND i.audio_enc IS NOT NULL)
		FROM sofreh s WHERE s.page=0 AND s.creator_hash=? ORDER BY s.created_at DESC`, hash)
	if rows != nil {
		for rows.Next() {
			var s sof
			var del int64
			if rows.Scan(&s.ID, &s.Name, &s.Username, &s.CreatedAt, &del, &s.Items, &s.Voice) == nil {
				s.Deleted = del != 0
				sofrehs = append(sofrehs, s)
			}
		}
		rows.Close()
	}
	type msg struct {
		Message   string `json:"message"`
		CreatedAt int64  `json:"createdAt"`
		Read      bool   `json:"read"`
	}
	msgs := []msg{}
	mrows, _ := sqldbRead.Query("SELECT message, created_at, read FROM contact WHERE sender_hash=? ORDER BY created_at DESC LIMIT 20", hash)
	if mrows != nil {
		for mrows.Next() {
			var m msg
			var rd int64
			if mrows.Scan(&m.Message, &m.CreatedAt, &rd) == nil {
				m.Read = rd != 0
				msgs = append(msgs, m)
			}
		}
		mrows.Close()
	}
	orders := []string{}
	payments, err := sqldbRead.Query(`SELECT o.code FROM paid_order o JOIN sofreh s ON s.id=o.sofreh_id
        JOIN sofreh root ON root.id=COALESCE(s.group_id,s.id) WHERE root.creator_hash=?
        ORDER BY o.created_at DESC,o.id DESC LIMIT 20`, hash)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer payments.Close()
	for payments.Next() {
		var code string
		if payments.Scan(&code) != nil {
			w.WriteHeader(500)
			return
		}
		orders = append(orders, code)
	}
	if payments.Err() != nil {
		w.WriteHeader(500)
		return
	}
	noStoreJSON(w, map[string]any{"orderCodes": orders, "id": short, "sofrehs": sofrehs, "support": msgs})
}
