package app

import (
	"context"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"math/rand"
	"net/http"
	"strings"
)

// isAdminPath mirrors lib/admin.ts: slug must match ADMIN_PATH (min 16 chars).
func isAdminPath(slug string) bool {
	return len(adminPath) >= 16 && slug == adminPath
}

// checkAdminPassword: ADMIN_PASSWORD_HASH is "scrypt$<salt hex>$<hash hex>".
func checkAdminPasswordHash(ctx context.Context, stored, password string) (bool, error) {
	parts := strings.Split(stored, "$")
	if len(parts) != 3 || parts[0] != "scrypt" || parts[1] == "" || parts[2] == "" {
		return false, nil
	}
	salt, err1 := hex.DecodeString(parts[1])
	want, err2 := hex.DecodeString(parts[2])
	if err1 != nil || err2 != nil || len(want) == 0 {
		return false, nil
	}
	got, err := scryptKeyCtxAdmin(ctx, password, salt, len(want))
	if err != nil {
		return false, err
	}
	return subtle.ConstantTimeCompare(got, want) == 1, nil
}

func adminSignedIn(r *http.Request) bool {
	_, role := adminIdentity(r)
	// Limited admin roles have no public placement or rate-limit bypass.
	return role == "owner" || role == "manager" || role != "" && (strings.HasPrefix(r.URL.Path, "/api/admin/") || strings.HasPrefix(r.URL.Path, "/api/page/admin/"))
}

// handleAdminLogin (§13): body cap first (413/400 before the slug
// check), wrong slug is an empty 404, then the login lock. A
// shape-invalid password records a fail directly; a well-shaped one
// reserves its attempt before scrypt so parallel guesses cannot all
// slip past the lock — success clears the reservation, failure leaves
// it as the recorded fail.
func handleAdminLogin(w http.ResponseWriter, r *http.Request) {
	b, ok := cappedJSONBody(w, r, 8000, "پیام خیلی بلنده.")
	if !ok {
		return
	}
	slug, slugOK := jsField(b, "slug").(string)
	if !slugOK || !isAdminPath(slug) {
		w.WriteHeader(404)
		return
	}
	const locked = "چند بار رمز اشتباه زدی. ۱۵ دقیقه دیگه دوباره امتحان کن."
	if loginLocked(r, "admin") {
		bad(w, locked, 429)
		return
	}
	usernameRaw, _ := jsField(b, "username").(string)
	username, usernameValid := normalizeExistingUsername(usernameRaw)
	if usernameRaw != "" && !usernameValid {
		noteLoginFail(r, "admin")
		bad(w, "رمز درست نیست.", 401)
		return
	}
	password, pwOK := jsField(b, "password").(string)
	if !pwOK || utf16Len(password) > 200 {
		noteLoginFail(r, "admin")
		bad(w, "رمز درست نیست.", 401)
		return
	}
	stamp, reserved := beginLoginAttempt(r, "admin")
	if !reserved {
		bad(w, locked, 429)
		return
	}
	var authed bool
	var authErr error
	if usernameRaw != "" {
		authed, authErr = checkAdminUser(r.Context(), username, password)
	} else {
		authed, authErr = checkAdminPasswordHash(r.Context(), adminPwHash, password)
	}
	if errors.Is(authErr, errScryptBusy) {
		clearLoginAttempt(r, "admin", stamp)
		badScryptBusy(w)
		return
	}
	if !authed {
		bad(w, "رمز درست نیست.", 401)
		return
	}
	clearLoginAttempt(r, "admin", stamp)
	w.Header().Set("Cache-Control", "no-store")
	setCookie(w, adminCookie, newAdminSessionFor(username), adminMaxAge)
	recordAdminEvent(username, "POST /api/admin/login", "")
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func handleAdminLogout(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	endAdminSession(readCookie(r, adminCookie))
	w.Header().Set("Cache-Control", "no-store")
	setCookie(w, adminCookie, "", 0)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func handleAdminRead(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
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
	if all, _ := jsField(b, "all").(bool); all {
		orders, _ := jsField(b, "orders").(bool)
		if _, role := adminIdentity(r); role == "finance" && !orders {
			w.WriteHeader(404)
			return
		}
		markAllContactsRead(orders)
		noStoreJSON(w, map[string]bool{"ok": true})
		return
	}
	id, idOK := jsField(b, "id").(string)
	if !idOK || utf16Len(id) > 40 {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	// read = (read !== false): only a literal false marks unread.
	readVal, isBool := jsField(b, "read").(bool)
	if !adminCanEditTicket(r, id) {
		w.WriteHeader(404)
		return
	}
	setContactRead(id, !(isBool && !readVal))
	noStoreJSON(w, map[string]bool{"ok": true})
}

func handleAdminFileUpload(w http.ResponseWriter, r *http.Request) {
	adminToggle(w, r, "file_upload_enabled", fileUploadEnabled)
}

// GET /api/admin/data: Go-only aggregate of everything the admin
// panel pages render (the per-page props live under
// /api/page/admin/*, see pagedata_admin.go). Row shapes are db.go's
// AdminSofreh (incl. hideNames), AdminItem and ContactMessage (incl.
// telegram/reply/reply_at/can_reply).
func handleAdminData(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	noStoreJSON(w, map[string]any{
		"stats":              adminStats(),
		"extra":              adminExtraStats(),
		"counts":             adminCounts(),
		"totalGuests":        cachedTotalGuests(),
		"itemTypes":          itemTypeDistribution(),
		"designs":            designDistribution(),
		"topGuests":          topGuests(5),
		"server":             serverMetrics(),
		"series":             adminActivity(14),
		"recent":             orEmpty(recentSofrehs(30)),
		"items":              orEmpty(recentItems(20)),
		"top":                orEmpty(topSofrehs(5)),
		"contacts":           orEmpty(listContacts(50)),
		"storage":            storageStats(),
		"referrals":          referralStats(5),
		"fileUploadEnabled":  fileUploadEnabled(),
		"audioEnabled":       audioEnabled(),
		"carpetThemeEnabled": carpetThemeEnabled(),
		"maxSofrehs":         maxSofrehs(),
		"sofrehCount":        logicalSofrehCount(),
	})
}

func handleFal(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "fal", 60, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	if asked := r.URL.Query().Get("id"); asked != "" {
		num := jsNumber(asked)
		ids, err := getGhazalIDs()
		if err != nil {
			bad(w, "الان به دیوان حافظ دسترسی نداریم، کمی بعد دوباره امتحان کن.", 503)
			return
		}
		id := int(num)
		found := false
		if num == float64(id) {
			for _, v := range ids {
				if v == id {
					found = true
				}
			}
		}
		if !found {
			bad(w, "فال پیدا نشد.", 404)
			return
		}
		g, err := getGhazal(id)
		if err != nil {
			bad(w, "الان به دیوان حافظ دسترسی نداریم، کمی بعد دوباره امتحان کن.", 503)
			return
		}
		writeJSON(w, 200, g)
		return
	}
	ids, err := getGhazalIDs()
	if err != nil || len(ids) == 0 {
		bad(w, "الان به دیوان حافظ دسترسی نداریم، کمی بعد دوباره امتحان کن.", 503)
		return
	}
	g, err := getGhazal(ids[rand.Intn(len(ids))])
	if err != nil {
		bad(w, "الان به دیوان حافظ دسترسی نداریم، کمی بعد دوباره امتحان کن.", 503)
		return
	}
	writeJSON(w, 200, g)
}
