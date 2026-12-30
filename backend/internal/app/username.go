package app

import (
	"context"
	"database/sql"
	"encoding/hex"
	"errors"
	"net/http"
	"regexp"
	"strings"
)

// New usernames are 5 to 30 characters. Usernames registered before
// the minimum was raised (3 or 4 characters) must keep working for
// sign-in, so login lookups use the wider legacy pattern.
var usernameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9_.-]{4,29}$`)
var legacyUsernameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9_.-]{2,29}$`)
var reservedUsernames = map[string]bool{"admin": true, "owner": true, "api": true, "about": true, "find": true, "decomysofreh": true, "support": true}
var errUsernameTaken = errors.New("username taken")

func normalizeUsername(s string) (string, bool) {
	u := strings.ToLower(strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(s), "@")))
	return u, usernameRe.MatchString(u) && !reservedUsernames[u]
}

func normalizeExistingUsername(s string) (string, bool) {
	u := strings.ToLower(strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(s), "@")))
	return u, legacyUsernameRe.MatchString(u) && !reservedUsernames[u]
}

func usernameAvailable(u string) bool {
	var n int
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM sofreh WHERE username=? AND page=0", u).Scan(&n)
	if n > 0 {
		return false
	}
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM admin_user WHERE username=?", u).Scan(&n)
	return n == 0
}

func handleUsernameCheck(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "username-check", 120, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	u, ok := normalizeUsername(r.URL.Query().Get("username"))
	w.Header().Set("Cache-Control", "no-store")
	if !ok {
		writeJSON(w, 200, map[string]any{"username": u, "valid": false, "available": false})
		return
	}
	writeJSON(w, 200, map[string]any{"username": u, "valid": true, "available": usernameAvailable(u)})
}

// Public lookup so an owner can sign in by username instead of the
// long sofreh link. Returns only the id + KDF salt the existing login
// flow already exposes for a known id; password/E2E keys unchanged.
func handleOwnerByUsername(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "username-login", 60, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	u, ok := normalizeExistingUsername(r.URL.Query().Get("username"))
	if !ok {
		bad(w, "این نام کاربری پیدا نشد.", 404)
		return
	}
	var id string
	var salt sql.NullString
	err := sqldbRead.QueryRow("SELECT id,kdf_salt FROM sofreh WHERE username=? AND page=0 AND deleted_at IS NULL", u).Scan(&id, &salt)
	if err != nil || hidden[id] {
		bad(w, "این نام کاربری پیدا نشد.", 404)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{"id": id, "username": u, "kdfSalt": nullStr(salt), "iterations": kdfIters})
}

func handleOwnerSetUsername(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !hasSession(id, readCookie(r, ownerCookie)) && !chainSession(id, readCookie(r, ownerCookie)) {
		bad(w, "وارد نشده‌ای.", 401)
		return
	}
	v, _, ok := readJSONValue(r, maxJSONBody)
	if !ok {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	b, _ := jsonObject(v)
	raw, _ := b["username"].(string)
	u, valid := normalizeUsername(raw)
	if !valid {
		bad(w, "نام کاربری باید ۵ تا ۳۰ حرف انگلیسی، عدد، نقطه، خط تیره یا آندرلاین باشه.", 400)
		return
	}
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET username=? WHERE id=? AND page=0 AND (username IS NULL OR username=?)", u, groupID, u)
	if err != nil {
		bad(w, "این نام کاربری گرفته شده.", 409)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		// already has a different username, or id was a continuation page
		var cur sql.NullString
		_ = sqldbRead.QueryRow("SELECT username FROM sofreh WHERE id=? AND page=0", groupID).Scan(&cur)
		if !cur.Valid || cur.String != u {
			bad(w, "قبلاً نام کاربری ثبت کردی.", 409)
			return
		}
	}
	noStoreJSON(w, map[string]any{"ok": true, "username": u})
}

func chainSession(id, token string) bool {
	if token == "" {
		return false
	}
	var sid string
	err := sqldbRead.QueryRow("SELECT sofreh_id FROM session WHERE token_hash=? AND expires_at>?", hashToken(token), nowMs()).Scan(&sid)
	if err != nil {
		return false
	}
	g1, g2 := groupIDOf(id), groupIDOf(sid)
	return g1 != "" && g1 == g2
}

// ── Multiple admins ──
func hashAdminPassword(password string) (string, error) {
	salt := newHex(16)
	saltBytes, _ := hex.DecodeString(salt)
	h, err := scryptKeyCtx(context.Background(), password, saltBytes, 32)
	if err != nil {
		return "", err
	}
	return "scrypt$" + salt + "$" + hex.EncodeToString(h), nil
}

func checkAdminUser(ctx context.Context, username, password string) (bool, error) {
	var stored string
	if err := sqldbRead.QueryRow("SELECT password_hash FROM admin_user WHERE username=? AND enabled=1", username).Scan(&stored); err != nil {
		return false, nil
	}
	return checkAdminPasswordHash(ctx, stored, password)
}

type adminAccount struct {
	Role      string `json:"role"`
	Username  string `json:"username"`
	CreatedAt int64  `json:"createdAt"`
	Enabled   bool   `json:"enabled"`
}

func handleAdminAccounts(w http.ResponseWriter, r *http.Request) {
	if _, role := adminIdentity(r); role != "owner" {
		w.WriteHeader(404)
		return
	}
	if r.Method == http.MethodGet {
		rows, err := sqldbRead.QueryContext(r.Context(), "SELECT u.username,u.created_at,u.enabled,COALESCE(ar.role,'manager') FROM admin_user u LEFT JOIN admin_role ar ON u.username=ar.username ORDER BY u.created_at")
		if err != nil {
			w.WriteHeader(500)
			return
		}
		defer rows.Close()
		admins := []adminAccount{}
		for rows.Next() {
			var a adminAccount
			if rows.Scan(&a.Username, &a.CreatedAt, &a.Enabled, &a.Role) != nil {
				w.WriteHeader(500)
				return
			}
			admins = append(admins, a)
		}
		if rows.Err() != nil {
			w.WriteHeader(500)
			return
		}
		noStoreJSON(w, map[string]any{"admins": admins})
		return
	}
	body, ok := cappedJSONBody(w, r, 8000, "درخواست طولانی است.")
	if !ok {
		return
	}
	b, _ := jsonObject(body)
	raw, _ := b["username"].(string)
	u, valid := normalizeExistingUsername(raw)
	role, _ := b["role"].(string)
	if r.Method == http.MethodPost {
		u, valid = normalizeUsername(raw)
	}
	if !valid {
		bad(w, "نام کاربری نامعتبره.", 400)
		return
	}
	if r.Method != http.MethodDelete && role != "manager" && role != "support" && role != "finance" && role != "analyst" {
		bad(w, "نقش را انتخاب کنید.", 400)
		return
	}
	if !confirmOwner(w, r, b) {
		return
	}
	var hash string
	if r.Method == http.MethodPost {
		password, _ := b["password"].(string)
		if len([]rune(password)) < 8 || utf16Len(password) > 200 {
			bad(w, "رمز باید دست‌کم ۸ حرف داشته باشد.", 400)
			return
		}
		if !usernameAvailable(u) {
			bad(w, "این نام کاربری گرفته شده.", 409)
			return
		}
		var err error
		hash, err = hashAdminPassword(password)
		if err != nil {
			w.WriteHeader(500)
			return
		}
	}
	tx, err := sqldb.BeginTx(r.Context(), nil)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	if r.Method == http.MethodPost {
		if _, err = tx.Exec("INSERT INTO admin_user(username,password_hash,created_at) VALUES(?,?,?)", u, hash, nowMs()); err != nil {
			bad(w, "ساخت حساب انجام نشد.", 409)
			return
		}
	} else {
		var exists int
		if tx.QueryRow("SELECT 1 FROM admin_user WHERE username=?", u).Scan(&exists) != nil {
			bad(w, "این حساب وجود ندارد.", 409)
			return
		}
		if _, err = tx.Exec("DELETE FROM admin_session WHERE username=?", u); err != nil {
			w.WriteHeader(500)
			return
		}
	}
	if r.Method == http.MethodDelete {
		_, err = tx.Exec("DELETE FROM admin_user WHERE username=?", u)
	} else {
		_, err = tx.Exec("INSERT INTO admin_role(username,role) VALUES(?,?) ON CONFLICT(username) DO UPDATE SET role=excluded.role", u, role)
	}
	if err != nil || tx.Commit() != nil {
		w.WriteHeader(500)
		return
	}
	auditTarget(w, u)
	noStoreJSON(w, map[string]any{"ok": true, "username": u})
}
