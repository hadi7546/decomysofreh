package app

// Admin-made referral links: each code carries its own creation
// capacity. A visitor arriving with ?ref=<code> may create even while
// the total or hourly cap is full, until that code's capacity is used
// up. Usage is a counter claimed inside the create transaction, so
// concurrent creates can never overshoot a code, and deleting a
// sofreh does not refund its slot.

import (
	crand "crypto/rand"
	"database/sql"
	"math"
	"net/http"
	"regexp"
	"strings"
	"unicode/utf8"
)

type ReferralCode struct {
	ID         string `json:"id"`
	Code       string `json:"code"`
	Label      string `json:"label"`
	Capacity   int    `json:"capacity"`
	Used       int    `json:"used"`
	Remaining  int    `json:"remaining"`
	Enabled    bool   `json:"enabled"`
	CreatedAt  int64  `json:"createdAt"`
	UpdatedAt  int64  `json:"updatedAt"`
	LastUsedAt *int64 `json:"lastUsedAt"`
	URL        string `json:"url"`
}

var referralCodePattern = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{2,31}$`)

// normalizeReferralCode lowercases and validates a code coming from a
// link or the admin form. "" means invalid/absent.
func normalizeReferralCode(raw string) string {
	code := strings.ToLower(strings.TrimSpace(raw))
	if !referralCodePattern.MatchString(code) {
		return ""
	}
	return code
}

func referralCodeURL(code string) string {
	return strings.TrimRight(siteURL, "/") + "/?ref=" + code
}

func scanReferralCode(row interface{ Scan(...any) error }) (*ReferralCode, error) {
	var c ReferralCode
	var enabled int
	var lastUsed sql.NullInt64
	err := row.Scan(&c.ID, &c.Code, &c.Label, &c.Capacity, &c.Used, &enabled, &c.CreatedAt, &c.UpdatedAt, &lastUsed)
	if err != nil {
		return nil, err
	}
	c.Enabled = enabled != 0
	c.Remaining = c.Capacity - c.Used
	if c.Remaining < 0 {
		c.Remaining = 0
	}
	c.LastUsedAt = nullInt(lastUsed)
	c.URL = referralCodeURL(c.Code)
	return &c, nil
}

const referralCodeCols = "id, code, label, capacity, used, enabled, created_at, updated_at, last_used_at"

func listReferralCodes() []ReferralCode {
	rows, err := sqldbRead.Query("SELECT " + referralCodeCols + " FROM referral_code ORDER BY created_at DESC")
	if err != nil {
		return []ReferralCode{}
	}
	defer rows.Close()
	out := []ReferralCode{}
	for rows.Next() {
		if c, err := scanReferralCode(rows); err == nil {
			out = append(out, *c)
		}
	}
	return out
}

func referralCodeByID(id string) *ReferralCode {
	c, err := scanReferralCode(sqldbRead.QueryRow("SELECT "+referralCodeCols+" FROM referral_code WHERE id = ?", id))
	if err != nil {
		return nil
	}
	return c
}

// referralRemaining is the read-only pre-check for /api/status and the
// create handler's early exit: slots left on an enabled code, else 0.
// The authoritative claim happens in createSofreh's transaction.
func referralRemaining(raw string) int {
	code := normalizeReferralCode(raw)
	if code == "" {
		return 0
	}
	var remaining int
	err := sqldbRead.QueryRow(
		"SELECT capacity - used FROM referral_code WHERE code = ? AND enabled = 1", code).Scan(&remaining)
	if err != nil || remaining < 0 {
		return 0
	}
	return remaining
}

// claimReferralCode atomically spends one slot inside the create
// transaction. Returns the code row id when a slot was claimed.
func claimReferralCode(tx *sql.Tx, raw string, now int64) (string, bool) {
	code := normalizeReferralCode(raw)
	if code == "" {
		return "", false
	}
	res, err := tx.Exec(
		"UPDATE referral_code SET used = used + 1, last_used_at = ?, updated_at = ? WHERE code = ? AND enabled = 1 AND used < capacity",
		now, now, code)
	if err != nil {
		return "", false
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return "", false
	}
	var id string
	if err := tx.QueryRow("SELECT id FROM referral_code WHERE code = ?", code).Scan(&id); err != nil {
		return "", false
	}
	return id, true
}

const referralCodeAlphabet = "abcdefghjkmnpqrstuvwxyz23456789"

func generateReferralCode() string {
	b := make([]byte, 8)
	_, _ = crand.Read(b)
	var sb strings.Builder
	for _, x := range b {
		sb.WriteByte(referralCodeAlphabet[int(x)%len(referralCodeAlphabet)])
	}
	return sb.String()
}

// ── Admin CRUD ──────────────────────────────────────────────────────
// Unauthenticated callers get the same empty 404 as every admin route.

func referralCodeInput(b any) (label, code string, capacity int, ok bool) {
	labelRaw, labelOK := jsField(b, "label").(string)
	codeRaw, codeOK := jsField(b, "code").(string)
	capRaw, capOK := jsField(b, "capacity").(float64)
	if jsField(b, "label") != nil && !labelOK {
		return "", "", 0, false
	}
	if jsField(b, "code") != nil && !codeOK {
		return "", "", 0, false
	}
	if !capOK || capRaw != math.Trunc(capRaw) || capRaw < 1 || capRaw > 1_000_000 {
		return "", "", 0, false
	}
	label = strings.TrimSpace(labelRaw)
	if utf8.RuneCountInString(label) > 80 {
		return "", "", 0, false
	}
	if strings.TrimSpace(codeRaw) != "" {
		code = normalizeReferralCode(codeRaw)
		if code == "" {
			return "", "", 0, false
		}
	}
	return label, code, int(capRaw), true
}

func handleAdminReferralCodes(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	noStoreJSON(w, map[string]any{"ok": true, "codes": listReferralCodes()})
}

func handleAdminReferralCodeCreate(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	b, ok := cappedJSONBody(w, r, 8000, "پیام خیلی بلنده.")
	if !ok {
		return
	}
	label, code, capacity, valid := referralCodeInput(b)
	if !isJSObject(b) || !valid {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	now := nowMs()
	for attempt := 0; attempt < 8; attempt++ {
		candidate := code
		if candidate == "" {
			candidate = generateReferralCode()
		}
		id := newID()
		_, err := sqldb.Exec(
			"INSERT INTO referral_code (id, code, label, capacity, used, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 1, ?, ?)",
			id, candidate, label, capacity, now, now)
		if err == nil {
			noStoreJSON(w, map[string]any{"ok": true, "code": referralCodeByID(id), "codes": listReferralCodes()})
			return
		}
		if code != "" {
			bad(w, "این کد قبلاً ساخته شده.", 409)
			return
		}
		// generated code collided; try another
	}
	bad(w, "دوباره امتحان کن.", 500)
}

func handleAdminReferralCodeUpdate(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	id := r.PathValue("id")
	existing := referralCodeByID(id)
	if existing == nil {
		bad(w, "این لینک پیدا نشد.", 404)
		return
	}
	b, ok := cappedJSONBody(w, r, 8000, "پیام خیلی بلنده.")
	if !ok {
		return
	}
	if !isJSObject(b) {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	label, code, capacity := existing.Label, existing.Code, existing.Capacity
	enabled := existing.Enabled
	if raw := jsField(b, "label"); raw != nil {
		s, isStr := raw.(string)
		if !isStr || utf8.RuneCountInString(strings.TrimSpace(s)) > 80 {
			bad(w, "درخواست نامعتبره.", 400)
			return
		}
		label = strings.TrimSpace(s)
	}
	if raw := jsField(b, "code"); raw != nil {
		s, isStr := raw.(string)
		if !isStr || normalizeReferralCode(s) == "" {
			bad(w, "درخواست نامعتبره.", 400)
			return
		}
		code = normalizeReferralCode(s)
	}
	if raw := jsField(b, "capacity"); raw != nil {
		n, isNum := raw.(float64)
		if !isNum || n != math.Trunc(n) || n < 1 || n > 1_000_000 {
			bad(w, "درخواست نامعتبره.", 400)
			return
		}
		capacity = int(n)
	}
	if raw := jsField(b, "enabled"); raw != nil {
		v, isBool := raw.(bool)
		if !isBool {
			bad(w, "درخواست نامعتبره.", 400)
			return
		}
		enabled = v
	}
	enabledInt := 0
	if enabled {
		enabledInt = 1
	}
	_, err := sqldb.Exec(
		"UPDATE referral_code SET label = ?, code = ?, capacity = ?, enabled = ?, updated_at = ? WHERE id = ?",
		label, code, capacity, enabledInt, nowMs(), id)
	if err != nil {
		bad(w, "این کد قبلاً ساخته شده.", 409)
		return
	}
	noStoreJSON(w, map[string]any{"ok": true, "code": referralCodeByID(id), "codes": listReferralCodes()})
}

func handleAdminReferralCodeDelete(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	id := r.PathValue("id")
	if referralCodeByID(id) == nil {
		bad(w, "این لینک پیدا نشد.", 404)
		return
	}
	tx, err := sqldb.Begin()
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	if _, err := tx.Exec("UPDATE sofreh SET referral_code_id = NULL WHERE referral_code_id = ?", id); err != nil {
		w.WriteHeader(500)
		return
	}
	if _, err := tx.Exec("DELETE FROM referral_code WHERE id = ?", id); err != nil {
		w.WriteHeader(500)
		return
	}
	if err := tx.Commit(); err != nil {
		w.WriteHeader(500)
		return
	}
	noStoreJSON(w, map[string]any{"ok": true, "codes": listReferralCodes()})
}
