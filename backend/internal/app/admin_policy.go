package app

import (
	"context"
	"log"
	"net/http"
	"strconv"
	"strings"
)

// Bind authorization to the registered template, never a caller-provided
// header, navigation state or URL spelling. Existing named accounts retain
// manager privileges. Only the original password-only login is owner.
type policyMux struct{ *http.ServeMux }
type adminActor struct{ username, role string }
type actorKey struct{}

const adminIdentitySQL = `SELECT COALESCE(s.username,''), CASE WHEN COALESCE(s.username,'')='' THEN 'owner' ELSE COALESCE(ar.role,'manager') END
 FROM admin_session s LEFT JOIN admin_user u ON u.username=s.username LEFT JOIN admin_role ar ON ar.username=s.username
 WHERE (COALESCE(s.username,'')='' OR u.enabled=1) AND s.expires_at>?`

func adminIdentity(r *http.Request) (string, string) {
	if a, ok := r.Context().Value(actorKey{}).(adminActor); ok {
		return a.username, a.role
	}
	token := readCookie(r, adminCookie)
	if token == "" || len(token) > 100 {
		return "", ""
	}
	var username, role string
	if err := sqldbRead.QueryRowContext(r.Context(), adminIdentitySQL+" AND s.token_hash=?", nowMs(), hashToken(token)).Scan(&username, &role); err != nil {
		return "", ""
	}
	return username, role
}

func adminAllowed(role, path string) bool {
	if role == "owner" {
		return true
	}
	switch path {
	case "/api/admin/accounts", "/api/admin/audit", "/api/admin/sessions":
		return false
	}
	if role == "manager" {
		return true
	}
	switch path {
	case "/api/admin/logout":
		return role != ""
	case "/api/admin/lookup", "/api/admin/read", "/api/admin/inbox", "/api/admin/contact-reply", "/api/admin/contact-moderate", "/api/admin/ticket-workflow", "/api/page/admin/orders":
		return role == "support" || role == "finance"
	case "/api/page/admin/contacts":
		return role == "support"
	case "/api/admin/paid-orders", "/api/admin/payment-claims", "/api/admin/donations", "/api/admin/gifts", "/api/admin/gifts/{id}/revoke", "/api/admin/group-gifts", "/api/admin/group-gifts/{id}/close", "/api/admin/plus-sales", "/api/admin/plus-sales/sync", "/api/admin/plus-sales/import":
		return role == "finance"
	case "/api/admin/umami", "/api/page/admin/summary", "/api/page/admin/rates":
		return role == "analyst"
	}
	return false
}

func adminCanEditTicket(r *http.Request, id string) bool {
	_, role := adminIdentity(r)
	if role != "finance" {
		return role == "owner" || role == "manager" || role == "support"
	}
	var order bool
	return sqldbRead.QueryRowContext(r.Context(), "SELECT ("+orderRelatedExpr+") FROM contact WHERE id=?", id).Scan(&order) == nil && order
}

// Record only successful changes, using the route pattern and explicitly
// selected identifiers. Never copy credentials, cookies, query or body text.
type auditWriter struct {
	http.ResponseWriter
	code   int
	target string
}

func (w *auditWriter) WriteHeader(code int) {
	if w.code == 0 {
		w.code = code
	}
	w.ResponseWriter.WriteHeader(code)
}
func (w *auditWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }
func auditTarget(w http.ResponseWriter, id string) {
	if a, ok := w.(*auditWriter); ok {
		a.target = id
	}
}

func (mux policyMux) HandleFunc(pattern string, fn func(http.ResponseWriter, *http.Request)) {
	method, path, _ := strings.Cut(pattern, " ")
	if (!strings.HasPrefix(path, "/api/admin/") && !strings.HasPrefix(path, "/api/page/admin/")) || path == "/api/admin/login" || path == "/api/page/admin/session" {
		mux.ServeMux.HandleFunc(pattern, fn)
		return
	}
	mux.ServeMux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
		username, role := adminIdentity(r)
		w.Header().Set("Cache-Control", "no-store")
		if !adminAllowed(role, path) {
			w.WriteHeader(404)
			return
		}
		r = r.WithContext(context.WithValue(r.Context(), actorKey{}, adminActor{username, role}))
		if method == "GET" {
			fn(w, r)
			return
		}
		out := &auditWriter{ResponseWriter: w}
		fn(out, r)
		if out.code == 0 || out.code >= 200 && out.code < 300 {
			recordAdminEvent(username, pattern, out.target)
		}
	})
}

func recordAdminEvent(user, action, target string) {
	if _, err := sqldb.Exec("INSERT INTO admin_audit(username,action,target,created_at) VALUES(?,?,?,?)", user, action, target, nowMs()); err != nil {
		log.Print("admin audit write failed")
	}
}

func handleAdminAudit(w http.ResponseWriter, r *http.Request) {
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	if offset < 0 {
		offset = 0
	}
	rows, err := sqldbRead.QueryContext(r.Context(), "SELECT id,username,action,target,created_at FROM admin_audit ORDER BY id DESC LIMIT 51 OFFSET ?", offset)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer rows.Close()
	type event struct {
		ID        int64  `json:"id"`
		Username  string `json:"username"`
		Action    string `json:"action"`
		Target    string `json:"target"`
		CreatedAt int64  `json:"createdAt"`
	}
	events := []event{}
	for rows.Next() {
		var e event
		if rows.Scan(&e.ID, &e.Username, &e.Action, &e.Target, &e.CreatedAt) != nil {
			w.WriteHeader(500)
			return
		}
		events = append(events, e)
	}
	if rows.Err() != nil {
		w.WriteHeader(500)
		return
	}
	noStoreJSON(w, map[string]any{"events": events[:min(50, len(events))], "more": len(events) > 50})
}

// Account and session changes require a fresh password check. Share the
// login limiter so this endpoint cannot grant a separate guessing budget.
func confirmOwner(w http.ResponseWriter, r *http.Request, b map[string]any) bool {
	if _, role := adminIdentity(r); role != "owner" {
		w.WriteHeader(404)
		return false
	}
	pw, _ := b["confirmPassword"].(string)
	if pw == "" || utf16Len(pw) > 200 {
		bad(w, "رمز مدیر اصلی را وارد کنید.", 400)
		return false
	}
	stamp, ok := beginLoginAttempt(r, "admin")
	if !ok {
		bad(w, "چند دقیقه بعد دوباره تلاش کنید.", 429)
		return false
	}
	valid, err := checkAdminPasswordHash(r.Context(), adminPwHash, pw)
	if err == nil && !valid {
		bad(w, "رمز مدیر اصلی درست نیست.", 401)
		return false
	}
	clearLoginAttempt(r, "admin", stamp)
	if err != nil {
		badScryptBusy(w)
		return false
	}
	return true
}

func handleAdminSessions(w http.ResponseWriter, r *http.Request) {
	var revoke string
	if r.Method == http.MethodDelete {
		body, ok := cappedJSONBody(w, r, 8000, "درخواست طولانی است.")
		if !ok {
			return
		}
		b, _ := jsonObject(body)
		revoke, _ = b["id"].(string)
		if revoke == "" {
			bad(w, "شناسه نشست را وارد کنید.", 400)
			return
		}
		if !confirmOwner(w, r, b) {
			return
		}
	}
	type session struct {
		ID        string `json:"id"`
		Username  string `json:"username"`
		Role      string `json:"role"`
		ExpiresAt int64  `json:"expiresAt"`
		Current   bool   `json:"current"`
	}
	rows, err := sqldbRead.QueryContext(r.Context(), `SELECT s.token_hash, s.expires_at,COALESCE(s.username,''),CASE WHEN COALESCE(s.username,'')='' THEN 'owner' ELSE COALESCE(ar.role,'manager') END
 FROM admin_session s LEFT JOIN admin_user u ON u.username=s.username LEFT JOIN admin_role ar ON ar.username=s.username
 WHERE (COALESCE(s.username,'')='' OR u.enabled=1) AND s.expires_at>? ORDER BY s.expires_at DESC`, nowMs())
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer rows.Close()
	current := hashToken(readCookie(r, adminCookie))
	sessions := []session{}
	for rows.Next() {
		var s session
		var hashed string
		if rows.Scan(&hashed, &s.ExpiresAt, &s.Username, &s.Role) != nil {
			w.WriteHeader(500)
			return
		}
		s.Current = hashed == current
		s.ID = hashToken("session:" + hashed)
		if revoke == s.ID {
			if s.Current {
				bad(w, "برای پایان نشست فعلی از گزینه خروج استفاده کنید.", 400)
				return
			}
			rows.Close()
			if _, err := sqldb.Exec("DELETE FROM admin_session WHERE token_hash=?", hashed); err != nil {
				w.WriteHeader(500)
				return
			}
			auditTarget(w, s.Username)
			noStoreJSON(w, map[string]bool{"ok": true})
			return
		}
		sessions = append(sessions, s)
	}
	if rows.Err() != nil {
		w.WriteHeader(500)
		return
	}
	if revoke != "" {
		bad(w, "نشست دیگر فعال نیست.", 409)
		return
	}
	noStoreJSON(w, map[string]any{"sessions": sessions})
}
