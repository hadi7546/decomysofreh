package app

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"strings"
)

// Diagnostic link (/check): the user who hits "اینترنت قطع شد" while
// creating a sofreh opens it, the page probes connectivity/latency/
// webview and posts an anonymized report here. No name, username,
// password or letter content is ever collected; the IP is stored only
// as a hash so repeat reports from one connection can be grouped.
func handleDiagPing(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "diag-ping", 120, 10*60*1000) {
		bad(w, "زیادی تلاش کردی، یه کم صبر کن.", 429)
		return
	}
	// Drain the probe body (the page sends creation-sized payloads to
	// see whether big POSTs are what dies on the user's connection).
	n, _ := io.Copy(io.Discard, io.LimitReader(r.Body, 256*1024))
	gate, _ := checkCreationGate()
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{
		"ok": true, "serverTime": nowMs(), "received": n,
		"full": gate != gateOK, "hourlyFull": gate == gateHourlyFull,
		"commitSha": commitSHA(),
		"country":   r.Header.Get("CF-IPCountry"),
	})
}

func handleDiagReport(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "diag-report", 10, 10*60*1000) {
		bad(w, "زیادی تلاش کردی، یه کم صبر کن.", 429)
		return
	}
	b, ok := cappedJSONBody(w, r, 32768, "پیام خیلی بلنده.")
	if !ok {
		return
	}
	payload, err := json.Marshal(b)
	if err != nil || !isJSObject(b) {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	sum := sha256.Sum256([]byte("diag:" + clientIP(r)))
	ua := r.UserAgent()
	if len(ua) > 300 {
		ua = ua[:300]
	}
	code := strings.ToUpper(newID()[:6])
	if _, err := sqldb.Exec(
		"INSERT INTO diag_report (id, code, payload, ip_hash, country, ua, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
		newID(), code, string(payload), hex.EncodeToString(sum[:16]),
		r.Header.Get("CF-IPCountry"), ua, nowMs(),
	); err != nil {
		bad(w, "ثبت نشد، دوباره امتحان کن.", 500)
		return
	}
	// Keep only the newest 500 reports; this is a debugging aid.
	_, _ = sqldb.Exec("DELETE FROM diag_report WHERE id NOT IN (SELECT id FROM diag_report ORDER BY created_at DESC LIMIT 500)")
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{"ok": true, "code": code})
}

func handleAdminDiag(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	rows, err := sqldbRead.Query(
		"SELECT code, payload, country, ua, created_at FROM diag_report ORDER BY created_at DESC LIMIT 100")
	if err != nil {
		bad(w, "خطا", 500)
		return
	}
	defer rows.Close()
	reports := []map[string]any{}
	for rows.Next() {
		var code, payload, country, ua string
		var created int64
		if rows.Scan(&code, &payload, &country, &ua, &created) != nil {
			continue
		}
		var parsed any
		_ = json.Unmarshal([]byte(payload), &parsed)
		reports = append(reports, map[string]any{
			"code": code, "country": country, "ua": ua,
			"createdAt": created, "data": parsed,
		})
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{"reports": reports})
}
