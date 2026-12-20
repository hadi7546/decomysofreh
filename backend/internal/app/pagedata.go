package app

// Page-data endpoints for the SPA frontend: the exact props the Node
// server components computed per request, exposed as JSON.
//
//	GET /api/page/guest/{id}  ~ s/[id]/page.tsx  -> <Guest …/>
//	GET /api/page/owner/{id}  ~ s/[id]/owner/page.tsx -> <Owner …/>
//	GET /api/page/about       ~ about/page.tsx (contact replies + sha)
//	GET /api/config           ~ home page props (unlockAt) + root shell
//	                            (umami id, site url) + /api/status's full
//
// /api/status itself is deliberately untouched (parity: Node returns
// exactly {"full":bool}); the SPA reads unlockAt from /api/config.
//
// All three page endpoints are cookie-dependent or personal, so they
// are no-store. Unknown/hidden sofreh ids 404 with the same Persian
// error the other sofreh routes use (Node renders its not-found page).

import (
	"bytes"
	"database/sql"
	"fmt"
	"image"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sync"
)

// ── Carpet theme (src/lib/theme.ts) ────────────────────────────────

// themeVars is catalog.ts ThemeVars: CSS variable overrides, or nil
// when the admin carpet-theme toggle is off (Node passes undefined;
// JSON null here). An enabled toggle with no derivable theme yields
// an empty object, exactly like sofrehThemeStyle returning {}.
type themeVars map[string]string

var carpetThemes = map[string]struct {
	hue, sat float64
	accent   string
}{
	"toranj":  {222, 0.45, "#9db4e2"},
	"kashan":  {352, 0.42, "#e88a90"},
	"qashqai": {14, 0.52, "#ebdcbc"},
	"termeh":  {340, 0.55, "#e7b45a"},
	"gelim":   {32, 0.45, "#e3aa54"},
	"lori":    {356, 0.5, "#eda06a"},
	"balochi": {350, 0.5, "#e7c47c"},
	"golvani": {355, 0.45, "#e88a90"},
}

// hslHex mirrors theme.ts hsl(): h in degrees, s/l in 0..1.
func hslHex(h, s, l float64) string {
	f := func(n float64) int {
		k := math.Mod(n+h/30, 12)
		a := s * math.Min(l, 1-l)
		return int(math.Round(255 * (l - a*math.Max(-1, math.Min(k-3, math.Min(9-k, 1))))))
	}
	return fmt.Sprintf("#%02x%02x%02x", f(0), f(8), f(4))
}

func alphaHex(hex string, a float64) string {
	var r, g, b int
	_, _ = fmt.Sscanf(hex, "#%02x%02x%02x", &r, &g, &b)
	// JS prints 0.08 / 0.06 / 0.14 / 0.18 / 0.13 without trailing zeros.
	return fmt.Sprintf("rgb(%d %d %d / %s)", r, g, b, trimFloat(a))
}

func trimFloat(a float64) string {
	s := fmt.Sprintf("%.2f", a)
	for len(s) > 0 && s[len(s)-1] == '0' {
		s = s[:len(s)-1]
	}
	if len(s) > 0 && s[len(s)-1] == '.' {
		s = s[:len(s)-1]
	}
	return s
}

func themePalette(hue, sat float64, accent string) themeVars {
	foreground := hslHex(hue, 0.3, 0.93)
	return themeVars{
		"--background":           hslHex(hue, math.Min(sat, 0.45), 0.055),
		"--foreground":           foreground,
		"--card":                 hslHex(hue, math.Min(sat, 0.4), 0.085),
		"--card-foreground":      foreground,
		"--popover":              hslHex(hue, math.Min(sat, 0.4), 0.1),
		"--popover-foreground":   foreground,
		"--secondary":            alphaHex(accent, 0.08),
		"--secondary-foreground": foreground,
		"--muted":                alphaHex(accent, 0.06),
		"--muted-foreground":     hslHex(hue, 0.25, 0.76),
		"--accent":               alphaHex(accent, 0.08),
		"--accent-foreground":    foreground,
		"--border":               alphaHex(accent, 0.14),
		"--input":                alphaHex(accent, 0.18),
		"--ring":                 accent,
		"--gold":                 accent,
		"--theme-glow":           alphaHex(accent, 0.13),
	}
}

// Uploaded-photo themes are cached per image filename (uploads are
// immutable), capped at 500 entries like theme.ts; misses are not
// cached so a transient S3/disk failure retries next request.
var (
	uploadThemeMu    sync.Mutex
	uploadThemeCache = map[string]themeVars{}
	uploadThemeOrder []string
)

var uploadImageRe = regexp.MustCompile(`^[a-f0-9]{32}\.webp$`)

// uploadTheme mirrors theme.ts uploadTheme(): dominant color of the
// photo (local disk first, then S3 — unlike the image route), clamped
// to a dark readable palette. DEVIATION: sharp's stats().dominant is
// libvips' histogram peak; here the peak of a 32-step-per-channel
// histogram over a ≤64×64 downscale, averaged within the winning
// bucket. Same hue family, not bit-identical RGB.
func uploadTheme(imageName string) themeVars {
	if !uploadImageRe.MatchString(imageName) {
		return nil
	}
	body, err := os.ReadFile(filepath.Join(uploadDir(), imageName))
	if err != nil {
		var ok bool
		body, ok = storedBytes("uploads/"+imageName, filepath.Join(uploadDir(), imageName))
		if !ok {
			return nil
		}
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(body))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 ||
		int64(cfg.Width)*int64(cfg.Height) > maxUploadPixels {
		return nil
	}
	img, _, err := image.Decode(bytes.NewReader(body))
	if err != nil {
		return nil
	}
	// fit inside 64×64, never upscale (sharp resize(64,64,{fit:"inside"}))
	w, h := cfg.Width, cfg.Height
	if w > 64 || h > 64 {
		scale := math.Min(64/float64(w), 64/float64(h))
		w = max(1, int(float64(w)*scale+0.5))
		h = max(1, int(float64(h)*scale+0.5))
		img = coverResize(img, w, h)
	}
	type bucket struct{ n, r, g, b int }
	buckets := map[[3]int]*bucket{}
	b := img.Bounds()
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			r, g, bl, _ := img.At(x, y).RGBA()
			key := [3]int{int(r>>8) >> 5, int(g>>8) >> 5, int(bl>>8) >> 5}
			bk := buckets[key]
			if bk == nil {
				bk = &bucket{}
				buckets[key] = bk
			}
			bk.n++
			bk.r += int(r >> 8)
			bk.g += int(g >> 8)
			bk.b += int(bl >> 8)
		}
	}
	var best *bucket
	for _, bk := range buckets {
		if best == nil || bk.n > best.n {
			best = bk
		}
	}
	if best == nil || best.n == 0 {
		return nil
	}
	dr := float64(best.r/best.n) / 255
	dg := float64(best.g/best.n) / 255
	db := float64(best.b/best.n) / 255
	mx := math.Max(dr, math.Max(dg, db))
	mn := math.Min(dr, math.Min(dg, db))
	l := (mx + mn) / 2
	d := mx - mn
	if d == 0 {
		return nil
	}
	var s float64
	if l > 0.5 {
		s = d / (2 - mx - mn)
	} else {
		s = d / (mx + mn)
	}
	if s < 0.12 { // near-grayscale: no hue worth theming from
		return nil
	}
	var hue float64
	switch mx {
	case dr:
		hue = math.Mod((dg-db)/d, 6)
	case dg:
		hue = (db-dr)/d + 2
	default:
		hue = (dr-dg)/d + 4
	}
	hue = math.Mod(hue*60+360, 360)
	accent := hslHex(hue, math.Min(math.Max(s, 0.35), 0.65), 0.72)
	return themePalette(hue, math.Min(s, 0.55), accent)
}

// sofrehThemeStyle mirrors theme.ts sofrehThemeStyle(). Callers gate
// on carpetThemeEnabled() (default OFF) exactly like the Node pages.
func sofrehThemeStyle(s *Sofreh) themeVars {
	if s.Design != "upload" {
		if t, ok := carpetThemes[s.Design]; ok {
			return themePalette(t.hue, t.sat, t.accent)
		}
		return themeVars{}
	}
	if s.Image == nil {
		return themeVars{}
	}
	name := *s.Image
	uploadThemeMu.Lock()
	if v, ok := uploadThemeCache[name]; ok {
		uploadThemeMu.Unlock()
		return v
	}
	uploadThemeMu.Unlock()
	v := uploadTheme(name)
	if v == nil {
		return themeVars{}
	}
	uploadThemeMu.Lock()
	if _, ok := uploadThemeCache[name]; !ok {
		for len(uploadThemeCache) >= 500 && len(uploadThemeOrder) > 0 {
			delete(uploadThemeCache, uploadThemeOrder[0])
			uploadThemeOrder = uploadThemeOrder[1:]
		}
		uploadThemeCache[name] = v
		uploadThemeOrder = append(uploadThemeOrder, name)
	}
	uploadThemeMu.Unlock()
	return v
}

// pageThemeVars: nil (JSON null) while the toggle is off — the fixed
// background stays the default experience, as in Node.
func pageThemeVars(s *Sofreh) themeVars {
	if !carpetThemeEnabled() {
		return nil
	}
	return sofrehThemeStyle(s)
}

// ── DB helpers the page components used ────────────────────────────

// guestItemPlacedAt: this guest's item anywhere in the chain (reported
// included), its placement time, and when they first pressed move (nil
// while the 60s window has not started). Latest first, so an admin who
// placed several gets the ring and move window on their most recent item.
func guestItemPlacedAt(groupID, guestHash string) (id string, createdAt int64, moveStartedAt *int64, ok bool) {
	var started sql.NullInt64
	err := sqldbRead.QueryRow(
		"SELECT i.id, i.created_at, i.move_started_at FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE (s.group_id = ? OR s.id = ?) AND i.guest_hash = ? ORDER BY i.created_at DESC LIMIT 1",
		groupID, groupID, guestHash).Scan(&id, &createdAt, &started)
	if started.Valid {
		moveStartedAt = &started.Int64
	}
	return id, createdAt, moveStartedAt, err == nil
}

// ── GET /api/page/guest/{id} ───────────────────────────────────────

func handlePageGuest(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	sofreh := getSofreh(id)
	if sofreh == nil {
		bad(w, "این سفره پیدا نشد.", 404)
		return
	}
	type pageOut struct {
		Sofreh Sofreh       `json:"sofreh"`
		Items  []PublicItem `json:"items"`
	}
	pages := sofrehPages(id)
	out := make([]pageOut, 0, len(pages))
	for _, p := range pages {
		out = append(out, pageOut{Sofreh: p, Items: publicItems(p.ID, p.HideNames)})
	}
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	// Node hashes whatever guest cookie value arrived (no token-shape
	// check on the page path); an absent cookie means no mine.
	var mineID *string
	var minePlacedAt *int64
	var mineMoveStartedAt *int64
	if guest := readCookie(r, guestCookie); guest != "" {
		if mid, at, started, ok := guestItemPlacedAt(groupID, hashToken(guest)); ok {
			mineID = &mid
			minePlacedAt = &at
			mineMoveStartedAt = started
		}
	}
	// file attach only on FILE_UPLOAD_GROUPS while the toggle is on;
	// voice notes while the audio toggle is on (page.tsx verbatim —
	// the pubKey requirement is enforced by the placement route).
	allowFile := fileUploadEnabled()
	allowAudio := audioEnabled()
	allowVideo := videoEnabledForSofreh(id)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{
		// id+name of the requested page, for generateMetadata
		// (title/description/canonical) without a second fetch.
		"sofreh":            map[string]any{"id": sofreh.ID, "name": sofreh.Name},
		"pages":             out,
		"mineId":            mineID,
		"minePlacedAt":      minePlacedAt,
		"mineMoveStartedAt": mineMoveStartedAt,
		"canPlaceMore":      adminSignedIn(r),
		"allowFile":         allowFile,
		"allowAudio":        allowAudio,
		"allowVideo":        allowVideo,
		"themeVars":         pageThemeVars(sofreh),
	})
}

// ── GET /api/page/owner/{id} ───────────────────────────────────────

// The owner page shell needs only id+name (+theme); the data itself
// comes from GET /api/sofreh/{id}/owner after login, as in Node.
func handlePageOwner(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	sofreh := getSofreh(id)
	w.Header().Set("Cache-Control", "no-store")
	if sofreh == nil {
		// Soft-deleted within its grace day: the owner page becomes
		// the restore screen instead of a 404.
		if deletedAt := deletedAtOf(id); deletedAt > 0 && nowMs() <= deletedAt+deleteGraceMs {
			var name string
			_ = sqldbRead.QueryRow("SELECT name FROM sofreh WHERE id = ?", id).Scan(&name)
			writeJSON(w, 200, map[string]any{
				"id": id, "name": name, "themeVars": nil,
				"deletedAt": deletedAt, "restoreUntil": deletedAt + deleteGraceMs,
			})
			return
		}
		bad(w, "این سفره پیدا نشد.", 404)
		return
	}
	writeJSON(w, 200, map[string]any{
		"id":        sofreh.ID,
		"name":      sofreh.Name,
		"themeVars": pageThemeVars(sofreh),
	})
}

// ── GET /api/page/about ────────────────────────────────────────────

var commitSHARe = regexp.MustCompile(`^[0-9a-f]{7,40}$`)

// commitSHA: Node bakes NEXT_PUBLIC_COMMIT_SHA at image build time;
// the Go binary reads COMMIT_SHA (falling back to the Next name) at
// runtime. null when unset/invalid, like the version line not rendering.
func commitSHA() *string {
	for _, k := range []string{"COMMIT_SHA", "NEXT_PUBLIC_COMMIT_SHA"} {
		if v := os.Getenv(k); commitSHARe.MatchString(v) {
			return &v
		}
	}
	return nil
}

func handlePageAbout(w http.ResponseWriter, r *http.Request) {
	messages := []SenderContactMessage{}
	if token := readCookie(r, contactCookie); len(token) == 32 && isB64u(token, 32, 32) {
		if msgs := contactMessagesForSender(hashToken(token), 50); msgs != nil {
			messages = msgs
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{
		"messages":  messages,
		"commitSha": commitSHA(),
	})
}

// ── GET /api/config ────────────────────────────────────────────────

// unlockAt was baked into the Node home shell at build time; the SPA
// fetches it here (plus the cap state, site url and umami id the root
// shell used). Same cache policy as /api/status.
func handleConfig(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "public, max-age=5, stale-while-revalidate=25")
	writeJSON(w, 200, map[string]any{
		"unlockAt":       unlockAtMs,
		"full":           sofrehCapReachedCached(),
		"siteUrl":        siteURL,
		"umamiWebsiteId": umamiWebsiteID,
	})
}
