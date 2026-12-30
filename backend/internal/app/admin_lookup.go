package app

import (
	"net/http"
	"strings"
)

// Lookup returns navigation targets only. Never search sealed letters or
// expose guest identifiers, payment tokens or support messages here.
func handleAdminLookup(w http.ResponseWriter, r *http.Request) {
	_, role := adminIdentity(r)
	boards := role == "owner" || role == "manager"
	payments := boards || role == "finance"
	if !payments && role != "support" {
		w.WriteHeader(404)
		return
	}
	if adminRateLimitedN(w, r, "admin-lookup", 300) {
		return
	}
	q := strings.TrimPrefix(strings.TrimSpace(r.URL.Query().Get("q")), "@")
	type result struct {
		Page  string `json:"page"`
		Label string `json:"label"`
		Value string `json:"value"`
	}
	matches := []result{}
	if len([]rune(q)) >= 2 && len([]rune(q)) <= 80 {
		read := func(page, sql string, args ...any) bool {
			rows, err := sqldbRead.QueryContext(r.Context(), sql, args...)
			if err != nil {
				return false
			}
			defer rows.Close()
			for rows.Next() {
				var m result
				m.Page = page
				if rows.Scan(&m.Label, &m.Value) != nil {
					return false
				}
				matches = append(matches, m)
			}
			return rows.Err() == nil
		}
		if boards && !read("sofrehs", `SELECT name || CASE WHEN username IS NULL THEN '' ELSE ' · @'||username END,id FROM sofreh
   WHERE page=0 AND deleted_at IS NULL AND (instr(lower(name),lower(?))>0 OR instr(username,lower(?))>0 OR id IN
    (SELECT COALESCE(group_id,id) FROM sofreh WHERE id=?))
   ORDER BY (username=lower(?)) DESC,created_at DESC,id LIMIT 6`, q, q, q, q) {
			w.WriteHeader(500)
			return
		}
		if payments && !read("paid", `SELECT code,code FROM paid_order WHERE instr(lower(code),lower(?))>0 OR id=? ORDER BY created_at DESC,id LIMIT 6`, q, q) {
			w.WriteHeader(500)
			return
		}
	}
	noStoreJSON(w, map[string]any{"results": matches})
}
