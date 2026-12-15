package app

import (
	"database/sql"
	"encoding/hex"
	"errors"
	"net/http"
	"regexp"
	"strings"

	"golang.org/x/crypto/scrypt"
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
	h, err := scrypt.Key([]byte(password), saltBytes, 16384, 8, 1, 32)
	if err != nil {
		return "", err
	}
	return "scrypt$" + salt + "$" + hex.EncodeToString(h), nil
}

func checkAdminUser(username, password string) bool {
	var stored string
	if err := sqldbRead.QueryRow("SELECT password_hash FROM admin_user WHERE username=? AND enabled=1", username).Scan(&stored); err != nil {
		return false
	}
	old := adminPwHash
	adminPwHash = stored
	ok := checkAdminPassword(password)
	adminPwHash = old
	return ok
}

type adminAccount struct {
	Username  string `json:"username"`
	CreatedAt int64  `json:"createdAt"`
	Enabled   bool   `json:"enabled"`
}

func handleAdminAccounts(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	if r.Method == http.MethodGet {
		rows, _ := sqldbRead.Query("SELECT username,created_at,enabled FROM admin_user ORDER BY created_at")
		out := []adminAccount{}
		if rows != nil {
			for rows.Next() {
				var a adminAccount
				var en int
				if rows.Scan(&a.Username, &a.CreatedAt, &en) == nil {
					a.Enabled = en != 0
					out = append(out, a)
				}
			}
			rows.Close()
		}
		noStoreJSON(w, map[string]any{"admins": out})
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
	if r.Method == http.MethodDelete {
		u, valid = normalizeExistingUsername(raw)
		if !valid {
			bad(w, "نام کاربری نامعتبره.", 400)
			return
		}
		_, _ = sqldb.Exec("DELETE FROM admin_user WHERE username=?", u)
		_, _ = sqldb.Exec("DELETE FROM admin_session WHERE username=?", u)
		noStoreJSON(w, map[string]bool{"ok": true})
		return
	}
	password, _ := b["password"].(string)
	if !valid || len([]rune(password)) < 8 || len([]rune(password)) > 200 {
		bad(w, "نام کاربری معتبر و رمز حداقل ۸ حرف لازم است.", 400)
		return
	}
	if !usernameAvailable(u) {
		bad(w, "این نام کاربری گرفته شده.", 409)
		return
	}
	hash, err := hashAdminPassword(password)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	if _, err := sqldb.Exec("INSERT INTO admin_user (username,password_hash,created_at) VALUES (?,?,?)", u, hash, nowMs()); err != nil {
		bad(w, "این نام کاربری گرفته شده.", 409)
		return
	}
	noStoreJSON(w, map[string]any{"ok": true, "username": u})
}
