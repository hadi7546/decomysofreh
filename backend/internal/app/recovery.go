package app

// Email recovery: the browser generates a 128-bit recovery code, wraps a
// second copy of the owner private key with it, and the server stores
// only that wrapped copy plus a SHA-256 hash of the code. The code
// itself passes through the server once, to be emailed to the owner,
// and is never stored or logged. Anyone holding the code can reset the
// password, which is exactly what the email warns about.

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"net/http"
	"net/mail"
	"regexp"
	"strings"
)

var recoveryCodeRe = regexp.MustCompile(`^[0-9A-HJKMNP-TV-Z]{26}$`)
var recoveryHashRe = regexp.MustCompile(`^[0-9a-f]{64}$`)

// normalizeRecoveryCode mirrors the browser: Persian/Arabic digits to
// Latin, lowercase up, separators dropped, Crockford aliases folded.
func normalizeRecoveryCode(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r >= '۰' && r <= '۹':
			r = '0' + (r - '۰')
		case r >= '٠' && r <= '٩':
			r = '0' + (r - '٠')
		case r >= 'a' && r <= 'z':
			r = r - 'a' + 'A'
		}
		switch r {
		case 'O':
			r = '0'
		case 'I', 'L':
			r = '1'
		case 'U':
			r = 'V'
		}
		if (r >= '0' && r <= '9') || (r >= 'A' && r <= 'Z') {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func recoveryCodeHash(normalized string) string {
	sum := sha256.Sum256([]byte("sofreh recovery v1:" + normalized))
	return hex.EncodeToString(sum[:])
}

func validEmail(s string) bool {
	if len(s) < 3 || len(s) > 254 || strings.ContainsAny(s, " \t\r\n") {
		return false
	}
	a, err := mail.ParseAddress(s)
	return err == nil && a.Address == s && strings.Contains(s, "@")
}

func maskEmail(s string) string {
	at := strings.LastIndex(s, "@")
	if at <= 0 {
		return ""
	}
	local, domain := s[:at], s[at+1:]
	if len(local) <= 2 {
		return local[:1] + "***@" + domain
	}
	return local[:2] + "***@" + domain
}

type recoveryRow struct {
	Email   string
	Wrapped string
	Hash    string
}

func getRecovery(groupID string) *recoveryRow {
	var r recoveryRow
	err := sqldbRead.QueryRow("SELECT email, wrapped_key, code_hash FROM owner_recovery WHERE group_id = ?", groupID).
		Scan(&r.Email, &r.Wrapped, &r.Hash)
	if err != nil {
		return nil
	}
	return &r
}

func saveRecovery(groupID, email, wrapped, hash string) error {
	_, err := sqldb.Exec(
		"INSERT INTO owner_recovery (group_id, email, wrapped_key, code_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) "+
			"ON CONFLICT(group_id) DO UPDATE SET email = excluded.email, wrapped_key = excluded.wrapped_key, code_hash = excluded.code_hash, updated_at = excluded.updated_at",
		groupID, email, wrapped, hash, nowMs(), nowMs())
	return err
}

// recoveryFields validates the enrollment payload shared by creation,
// settings, and reset. The plaintext code is accepted only so it can be
// emailed; it must hash to the stored hash, proving the browser really
// generated the code it wrapped the key with.
func recoveryFields(email, wrapped, hash, code string) (norm string, ok bool) {
	norm = normalizeRecoveryCode(code)
	if !validEmail(email) || !isWrapped(wrapped) || !recoveryHashRe.MatchString(hash) ||
		!recoveryCodeRe.MatchString(norm) || recoveryCodeHash(norm) != hash {
		return "", false
	}
	return norm, true
}

func formatRecoveryCode(norm string) string {
	parts := []string{norm[0:5], norm[5:10], norm[10:15], norm[15:20], norm[20:26]}
	return strings.Join(parts, "-")
}

// sendRecoveryEmail emails the code. Returns false when no SMTP sender
// is configured or sending fails; callers surface that honestly instead
// of pretending the code is safely in the inbox.
func sendRecoveryEmail(email, normCode, username string) bool {
	subject := "کد بازیابی سفره‌مو بچین"
	body := "سلام،\n\n" +
		"این کد بازیابی سفره‌ی توئه" + func() string {
		if username != "" {
			return " (نام کاربری: " + username + ")"
		}
		return ""
	}() + ":\n\n" +
		formatRecoveryCode(normCode) + "\n\n" +
		"اگه رمز سفره‌ت رو فراموش کردی، با این کد می‌تونی رمز جدید بذاری و نامه‌ها رو باز کنی.\n" +
		"این ایمیل رو نگه دار و کد رو به هیچ‌کس نده؛ هر کی این کد رو داشته باشه می‌تونه رمز سفره‌ت رو عوض کنه و نامه‌ها رو بخونه.\n" +
		"اگه رمز و این کد هر دو رو گم کنی، ما هم نمی‌تونیم نامه‌ها رو برات باز کنیم.\n\n" +
		"سفره‌مو بچین\ndecomysofreh.ir\n"
	return sendMail(email, subject, body)
}

func recoveryBody(r *http.Request) (map[string]any, bool) {
	v, _, ok := readJSONValue(r, maxJSONBody)
	if !ok {
		return nil, false
	}
	b, _ := jsonObject(v)
	if b == nil {
		b = map[string]any{}
	}
	return b, true
}

// GET /api/sofreh/{id}/owner/recovery: whether recovery email is set.
func handleOwnerRecoveryStatus(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	token := readCookie(r, ownerCookie)
	sessionID := sessionSofreh(token)
	w.Header().Set("Cache-Control", "no-store")
	if getSofreh(id) == nil || sessionID == nil || groupIDOf(*sessionID) != groupIDOf(id) {
		writeJSON(w, 401, map[string]string{"error": "وارد نشده‌ای."})
		return
	}
	rec := getRecovery(groupIDOf(id))
	if rec == nil {
		writeJSON(w, 200, map[string]any{"emailSet": false})
		return
	}
	writeJSON(w, 200, map[string]any{"emailSet": true, "maskedEmail": maskEmail(rec.Email)})
}

// POST /api/sofreh/{id}/owner/recovery: existing owner adds/changes the
// recovery email. Session plus password re-entry (authKey), like delete.
func handleOwnerRecoveryEnroll(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	token := readCookie(r, ownerCookie)
	sessionID := sessionSofreh(token)
	w.Header().Set("Cache-Control", "no-store")
	if getSofreh(id) == nil || sessionID == nil || groupIDOf(*sessionID) != groupIDOf(id) {
		writeJSON(w, 401, map[string]string{"error": "وارد نشده‌ای."})
		return
	}
	if rateLimited(r, "owner-recovery", 10, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	if loginLocked(r, id) {
		bad(w, loginLockedMsg, 429)
		return
	}
	b, ok := recoveryBody(r)
	if !ok {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	authKey, _ := b["authKey"].(string)
	if !isAuthKey(authKey) {
		noteLoginFail(r, id)
		bad(w, wrongPass, 401)
		return
	}
	stamp, ok := beginLoginAttempt(r, id)
	if !ok {
		bad(w, loginLockedMsg, 429)
		return
	}
	okPass, passErr := checkPassword(r.Context(), id, authKey)
	if errors.Is(passErr, errScryptBusy) {
		clearLoginAttempt(r, id, stamp)
		badScryptBusy(w)
		return
	}
	if !okPass {
		bad(w, wrongPass, 401)
		return
	}
	clearLoginAttempt(r, id, stamp)
	email := strings.TrimSpace(strVal(b["email"]))
	norm, valid := recoveryFields(email, strVal(b["recoveryWrappedKey"]), strVal(b["recoveryCodeHash"]), strVal(b["recoveryCode"]))
	if !valid {
		bad(w, "ایمیل رو درست وارد کن.", 400)
		return
	}
	if err := saveRecovery(groupIDOf(id), email, strVal(b["recoveryWrappedKey"]), strVal(b["recoveryCodeHash"])); err != nil {
		w.WriteHeader(500)
		return
	}
	username := ""
	if s := getSofreh(id); s != nil && s.Username != nil {
		username = *s.Username
	}
	sent := sendRecoveryEmail(email, norm, username)
	writeJSON(w, 200, map[string]any{"ok": true, "emailSent": sent, "maskedEmail": maskEmail(email)})
}

// recoveryAccount resolves username + code to the sofreh, enforcing the
// same lockout as login (separate account key so recovery guessing does
// not lock normal login, and vice versa).
func recoveryAccount(w http.ResponseWriter, r *http.Request, b map[string]any) (id, groupID string, rec *recoveryRow, ok bool) {
	u, valid := normalizeExistingUsername(strVal(b["username"]))
	norm := normalizeRecoveryCode(strVal(b["code"]))
	if !valid || !recoveryCodeRe.MatchString(norm) {
		bad(w, "نام کاربری یا کد بازیابی درست نیست.", 401)
		return "", "", nil, false
	}
	var sofrehID string
	err := sqldbRead.QueryRow("SELECT id FROM sofreh WHERE username = ? AND page = 0 AND deleted_at IS NULL", u).Scan(&sofrehID)
	if err != nil {
		bad(w, "نام کاربری یا کد بازیابی درست نیست.", 401)
		return "", "", nil, false
	}
	account := "recovery:" + sofrehID
	if loginLocked(r, account) {
		bad(w, loginLockedMsg, 429)
		return "", "", nil, false
	}
	groupID = groupIDOf(sofrehID)
	rec = getRecovery(groupID)
	stamp, began := beginLoginAttempt(r, account)
	if !began {
		bad(w, loginLockedMsg, 429)
		return "", "", nil, false
	}
	if rec == nil || subtle.ConstantTimeCompare([]byte(recoveryCodeHash(norm)), []byte(rec.Hash)) != 1 {
		// leave the reservation as the fail, like a wrong password
		bad(w, "نام کاربری یا کد بازیابی درست نیست.", 401)
		return "", "", nil, false
	}
	clearLoginAttempt(r, account, stamp)
	return sofrehID, groupID, rec, true
}

// POST /api/owner/recovery/verify: code check, returns the wrapped
// recovery copy so the browser can unwrap the private key.
func handleRecoveryVerify(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if rateLimited(r, "recovery-verify", 30, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	b, ok := recoveryBody(r)
	if !ok {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	id, _, rec, ok := recoveryAccount(w, r, b)
	if !ok {
		return
	}
	writeJSON(w, 200, map[string]any{"id": id, "recoveryWrappedKey": rec.Wrapped})
}

// POST /api/owner/recovery/reset: new password credentials plus a fresh
// recovery code, atomically replacing the old ones on every page. The
// old code stops working the moment this commits.
func handleRecoveryReset(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if rateLimited(r, "recovery-reset", 30, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	b, ok := recoveryBody(r)
	if !ok {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	id, groupID, rec, ok := recoveryAccount(w, r, b)
	if !ok {
		return
	}
	kdfSalt, authKey, wrappedKey := strVal(b["kdfSalt"]), strVal(b["authKey"]), strVal(b["wrappedKey"])
	if !isSalt(kdfSalt) || !isAuthKey(authKey) || !isWrapped(wrappedKey) {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	norm, valid := recoveryFields(rec.Email, strVal(b["recoveryWrappedKey"]), strVal(b["recoveryCodeHash"]), strVal(b["recoveryCode"]))
	if !valid {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	salt := newHex(16)
	hash, err := scryptHash(authKey, salt)
	if err != nil {
		if errors.Is(err, errScryptBusy) {
			badScryptBusy(w)
			return
		}
		w.WriteHeader(500)
		return
	}
	tx, err := sqldb.Begin()
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	// Re-check the old code inside the transaction: a parallel reset
	// that already consumed it must not let this one through.
	var curHash string
	if err := tx.QueryRow("SELECT code_hash FROM owner_recovery WHERE group_id = ?", groupID).Scan(&curHash); err != nil ||
		subtle.ConstantTimeCompare([]byte(recoveryCodeHash(normalizeRecoveryCode(strVal(b["code"])))), []byte(curHash)) != 1 {
		bad(w, "نام کاربری یا کد بازیابی درست نیست.", 401)
		return
	}
	if _, err := tx.Exec("UPDATE sofreh SET owner_salt = ?, owner_hash = ?, kdf_salt = ?, wrapped_key = ? WHERE group_id = ? OR id = ?",
		salt, hex.EncodeToString(hash), kdfSalt, wrappedKey, groupID, id); err != nil {
		w.WriteHeader(500)
		return
	}
	if _, err := tx.Exec("UPDATE owner_recovery SET wrapped_key = ?, code_hash = ?, updated_at = ? WHERE group_id = ?",
		strVal(b["recoveryWrappedKey"]), strVal(b["recoveryCodeHash"]), nowMs(), groupID); err != nil {
		w.WriteHeader(500)
		return
	}
	// Every existing session dies with the old password.
	if _, err := tx.Exec("DELETE FROM session WHERE sofreh_id IN (SELECT id FROM sofreh WHERE group_id = ? OR id = ?)", groupID, id); err != nil {
		w.WriteHeader(500)
		return
	}
	if err := tx.Commit(); err != nil {
		w.WriteHeader(500)
		return
	}
	username := ""
	if s := getSofreh(id); s != nil && s.Username != nil {
		username = *s.Username
	}
	sent := sendRecoveryEmail(rec.Email, norm, username)
	writeJSON(w, 200, map[string]any{"ok": true, "id": id, "emailSent": sent})
}
