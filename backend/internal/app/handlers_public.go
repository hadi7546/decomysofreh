package app

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"math"
	"mime"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// s3GetObject is the hook for the S3 agent (s3.go), mirroring s3ListPrefix
// in db.go: fetch one object by key ("uploads/<image>", "files/<stored>",
// "audio/<stored>"); ok=false means disabled/miss/failure and the caller
// falls back to local disk, exactly like s3.ts getS3Object returning null.
var s3GetObject func(key string) ([]byte, bool)

// storedBytes reads a stored object local-disk-first, S3 as fallback
// for files whose local copy was cleaned after mirroring.
func storedBytes(key, localPath string) ([]byte, bool) {
	// Local disk first: files still on the server need no S3 request
	// at all, which keeps provider load (and its 429s) for the
	// mirrored-only files that truly need it.
	if body, err := os.ReadFile(localPath); err == nil {
		return body, true
	}
	if s3GetObject != nil {
		if body, ok := s3GetObject(key); ok {
			// Cache-on-read: a mirrored-only file that made it back
			// from S3 stays on local disk, so the next play never
			// touches the provider again. Best effort and atomic:
			// write beside the target, then rename over it.
			if err := os.MkdirAll(filepath.Dir(localPath), 0o755); err == nil {
				tmp := localPath + ".cache-tmp"
				if os.WriteFile(tmp, body, 0o644) == nil {
					if os.Rename(tmp, localPath) != nil {
						_ = os.Remove(tmp)
					}
				}
			}
			return body, true
		}
	}
	return nil, false
}

// ── Shared body parsing (body.ts parity) ───────────────────────────

// readJSONValue mirrors readJsonCapped: tooLarge distinguishes the 413
// case; ok=false is a JSON parse failure (including empty body). The raw
// parsed value is returned so handlers can apply Node's typeof checks
// (null vs scalar vs array vs object all behave differently).
func readJSONValue(r *http.Request, max int64) (v any, tooLarge bool, ok bool) {
	b, tooLarge := readCapped(r, max)
	if tooLarge {
		return nil, true, false
	}
	if err := json.Unmarshal(b, &v); err != nil {
		return nil, false, false
	}
	return v, false, true
}

// jsonObject applies Node's `typeof v === "object"` field-read semantics:
// objects yield their map, arrays pass the check but every named field
// reads undefined (empty map), null/scalars fail.
func jsonObject(v any) (map[string]any, bool) {
	switch t := v.(type) {
	case map[string]any:
		return t, true
	case []any:
		return map[string]any{}, true
	default:
		return nil, false
	}
}

// jsTruthy mirrors JS truthiness for honeypot / presence checks.
func jsTruthy(v any) bool {
	switch t := v.(type) {
	case nil:
		return false
	case bool:
		return t
	case float64:
		return t != 0 && !math.IsNaN(t)
	case string:
		return t != ""
	default: // objects and arrays are always truthy
		return true
	}
}

// jsNumber mirrors JS Number(string): trims whitespace, "" is 0,
// 0x/0b/0o prefixes parse, "Infinity" parses, anything else invalid is NaN.
func jsNumber(s string) float64 {
	s = strings.TrimSpace(s)
	if s == "" {
		return 0
	}
	switch s {
	case "Infinity", "+Infinity":
		return math.Inf(1)
	case "-Infinity":
		return math.Inf(-1)
	}
	if len(s) > 2 && s[0] == '0' {
		var base int
		switch s[1] {
		case 'x', 'X':
			base = 16
		case 'b', 'B':
			base = 2
		case 'o', 'O':
			base = 8
		}
		if base != 0 {
			n, err := strconv.ParseInt(s[2:], base, 64)
			if err != nil {
				return math.NaN()
			}
			return float64(n)
		}
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return math.NaN()
	}
	return f
}

type formFile struct {
	filename    string
	contentType string
	data        []byte
}

type parsedForm struct {
	fields map[string]string    // first text value per name (form.get)
	files  map[string]*formFile // first file part per name
	seen   map[string]bool      // first occurrence of a name wins, either kind
}

// get mirrors form.get for text fields: "" when absent or a file part.
func (f *parsedForm) get(k string) string { return f.fields[k] }

// honeypot mirrors `if (form.get("website"))`: a non-empty string or any
// file part under that name counts.
func (f *parsedForm) honeypot() bool {
	return f.fields["website"] != "" || f.files["website"] != nil
}

// readFormCapped mirrors body.ts readFormCapped: the byte cap is enforced
// while streaming (readCapped), before multipart parsing; a parse failure
// is the 400 class, over-cap/stream-error the 413 class.
func readFormCapped(r *http.Request, max int64) (form *parsedForm, tooLarge bool, ok bool) {
	_, params, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || params["boundary"] == "" {
		// Node's formData() would fail to parse; still drain under the cap
		// first so an over-cap body reports 413, not 400.
		if _, tl := readCapped(r, max); tl {
			return nil, true, false
		}
		return nil, false, false
	}
	body, tooLarge := readCapped(r, max)
	if tooLarge {
		return nil, true, false
	}
	form = &parsedForm{
		fields: map[string]string{},
		files:  map[string]*formFile{},
		seen:   map[string]bool{},
	}
	mr := multipart.NewReader(bytes.NewReader(body), params["boundary"])
	for {
		part, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, false, false
		}
		name := part.FormName()
		data, err := io.ReadAll(part)
		part.Close()
		if err != nil {
			return nil, false, false
		}
		if name == "" || form.seen[name] {
			continue // form.get returns the first entry only
		}
		form.seen[name] = true
		// A part is a File iff its Content-Disposition carries a filename
		// parameter (even filename=""); otherwise it is a text field.
		_, dispParams, _ := mime.ParseMediaType(part.Header.Get("Content-Disposition"))
		if _, isFile := dispParams["filename"]; isFile {
			form.files[name] = &formFile{
				filename:    part.FileName(),
				contentType: part.Header.Get("Content-Type"),
				data:        data,
			}
		} else {
			form.fields[name] = string(data)
		}
	}
	return form, false, true
}

// truncateUTF16 mirrors JS string.slice(0, n): n UTF-16 code units. A
// surrogate pair straddling the cut is dropped whole (Go strings cannot
// hold the lone surrogate JS would produce).
func truncateUTF16(s string, n int) string {
	units := 0
	for i, r := range s {
		w := 1
		if r > 0xFFFF {
			w = 2
		}
		if units+w > n {
			return s[:i]
		}
		units += w
	}
	return s
}

// utf16Len mirrors JS string.length (UTF-16 code units).
func utf16Len(s string) int {
	n := 0
	for _, r := range s {
		if r > 0xFFFF {
			n += 2
		} else {
			n++
		}
	}
	return n
}

// isExecutableBytes mirrors filecheck.ts: MZ, ELF, Mach-O/FAT magics, or
// a #! shebang — content-based, extension ignored.
func isExecutableBytes(head []byte) bool {
	if len(head) >= 2 && head[0] == 0x4D && head[1] == 0x5A {
		return true
	}
	if len(head) >= 4 && head[0] == 0x7F && head[1] == 0x45 && head[2] == 0x4C && head[3] == 0x46 {
		return true
	}
	if len(head) >= 4 {
		magic := uint32(head[0])<<24 | uint32(head[1])<<16 | uint32(head[2])<<8 | uint32(head[3])
		switch magic {
		case 0xFEEDFACE, 0xFEEDFACF, 0xCEFAEDFE, 0xCFFAEDFE, 0xCAFEBABE:
			return true
		}
	}
	return len(head) >= 2 && head[0] == 0x23 && head[1] == 0x21
}

var (
	telegramURLRe   = regexp.MustCompile(`(?i)^(https?://)?(www\.)?t\.me/`)
	telegramNameRe  = regexp.MustCompile(`^[A-Za-z0-9_]{4,32}$`)
	telegramAlphaRe = regexp.MustCompile(`[A-Za-z_]`)
)

// normalizeTelegram mirrors telegram.ts: strip t.me URL / leading @ /
// trailing slashes; valid iff 4–32 word chars containing a letter or
// underscore (all-digit is a phone number, not a username).
func normalizeTelegram(raw string) *string {
	s := strings.TrimSpace(raw)
	s = telegramURLRe.ReplaceAllString(s, "")
	s = strings.TrimLeft(s, "@")
	s = strings.TrimRight(s, "/")
	if !telegramNameRe.MatchString(s) || !telegramAlphaRe.MatchString(s) {
		return nil
	}
	return &s
}

// ── GET /api/sofreh/{id}/items — live board ────────────────────────

func handleBoardItems(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	sofreh := getSofreh(id)
	if sofreh == nil {
		bad(w, "این سفره پیدا نشد.", 404)
		return
	}
	key := boardCacheKey(id, sofreh.HideNames)
	body, etag, hit := boardCacheGet(key)
	if !hit {
		out, err := loadBoardPages(r.Context(), id)
		if err != nil {
			http.Error(w, "board unavailable", http.StatusServiceUnavailable)
			return
		}
		pageIDs := make([]string, len(out))
		for i := range out {
			pageIDs[i] = out[i].ID
		}
		var buf bytes.Buffer
		enc := json.NewEncoder(&buf)
		enc.SetEscapeHTML(false)
		_ = enc.Encode(map[string]any{"pages": out})
		body = bytes.TrimRight(buf.Bytes(), "\n")
		sum := sha256.Sum256(body)
		etag = `"` + hex.EncodeToString(sum[:])[:16] + `"`
		boardCacheSet(key, body, etag, pageIDs)
	}
	h := w.Header()
	h.Set("Content-Type", "application/json")
	h.Set("Cache-Control", "public, max-age=2, stale-while-revalidate=3")
	h.Set("ETag", etag)
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(304)
		return
	}
	w.WriteHeader(200)
	_, _ = w.Write(body)
}

// ── GET /api/sofreh/{id}/meta — name for page metadata ─────────────
//
// The guest page is a static shell; only its <title>/OG tags are
// per-sofreh, and those need just the name. The owner can rename the
// sofreh, so this answer is never cached: a rename reaches the
// title/OG tags on the very next request.

func handleSofrehMeta(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var name, language string
	if hidden[id] || sqldbRead.QueryRowContext(r.Context(), "SELECT name, language FROM sofreh WHERE id=? AND deleted_at IS NULL", id).Scan(&name, &language) != nil {
		bad(w, "این سفره پیدا نشد.", 404)
		return
	}
	noStoreJSON(w, map[string]string{"id": id, "name": name, "language": language})
}

// ── GET /api/sofreh/{id}/mine — guest bootstrap ────────────────────
//
// The guest page HTML is a static shell shared by everyone, so the
// browser bootstraps from here plus /items: the caller's own item id
// and placement time (the guest cookie is HttpOnly, so only the
// server can resolve it), and the per-sofreh bits the board payload
// does not carry (name, public key for sealing, file/voice toggles,
// carpet theme). Returns only the caller's own item, never anyone
// else's data.

func handleMine(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	sofreh := getSofreh(id)
	if sofreh == nil {
		bad(w, "این سفره پیدا نشد.", 404)
		return
	}
	var mineID *string
	var minePlacedAt *int64
	var mineMoveStartedAt *int64
	var mineGuest *string
	mineHasVideo, mineHasAudio, mineHasFile := false, false, false
	if guest := readCookie(r, guestCookie); guest != "" {
		groupID := groupIDOf(id)
		if groupID == "" {
			groupID = id
		}
		// Read ownership and attachment flags from the same SQLite snapshot.
		err := sqldbRead.QueryRowContext(r.Context(), `SELECT i.id,i.created_at,i.move_started_at,i.guest,
			i.video_stored IS NOT NULL,i.audio_stored IS NOT NULL,i.file_stored IS NOT NULL
			FROM item i JOIN sofreh s ON s.id=i.sofreh_id
			WHERE (s.group_id=? OR s.id=?) AND i.guest_hash=?
			ORDER BY i.created_at DESC LIMIT 1`, groupID, groupID, hashToken(guest)).
			Scan(&mineID, &minePlacedAt, &mineMoveStartedAt, &mineGuest, &mineHasVideo, &mineHasAudio, &mineHasFile)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			w.WriteHeader(500)
			return
		}
	}
	prices := paidItemPrices()
	catalog := itemCatalogWithPrices(prices)
	admin := adminSignedIn(r)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{
		"mineId":            mineID,
		"minePlacedAt":      minePlacedAt,
		"mineMoveStartedAt": mineMoveStartedAt,
		"mineGuest":         mineGuest,
		"mineHasAudio":      mineHasAudio,
		"mineHasVideo":      mineHasVideo,
		"mineHasFile":       mineHasFile,
		"unlocked":          nowMs() >= unlockAtMs,
		// Only ever true for the caller's own valid admin session;
		// the UI keeps the place button visible for them.
		"canPlaceMore":      admin,
		"name":              sofreh.Name,
		"language":          sofreh.Language,
		"pubKey":            sofreh.PubKey,
		"allowFile":         fileUploadEnabled(),
		"allowAudio":        audioEnabled(),
		"allowVideo":        videoEnabledForSofreh(id),
		"allowPaid":         paidVisibleForSofreh(r, id),
		"paidFree":          admin,
		"prices":            prices,
		"itemConfig":        catalog,
		"itemConfigVersion": itemConfigVersion(catalog),
		"themeVars":         pageThemeVars(sofreh),
	})
}

// ── POST /api/item/{id}/move-start — start the move window ─────────
// Pressing «جابه‌جاش کن» starts the guest's one 60s move window; until
// then no timer runs. The first press stamps move_started_at and later
// presses return the same stamp, so the window never extends.

func handleMoveStart(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !adminSignedIn(r) && rateLimited(r, "move", 20, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	guestIDVal, _ := guestID(r)
	guestHash := hashToken(guestIDVal)

	placementMu.Lock()
	item := getItemForMove(id)
	if item == nil {
		placementMu.Unlock()
		bad(w, "این چیزی پیدا نشد.", 404)
		return
	}
	if item.GuestHash == nil || *item.GuestHash != guestHash {
		placementMu.Unlock()
		bad(w, "این مال تو نیست.", 403)
		return
	}
	started := item.MoveStartedAt
	if started == nil {
		now := nowMs()
		if err := startMoveWindow(id, now); err != nil {
			placementMu.Unlock()
			w.WriteHeader(500)
			return
		}
		started = &now
	}
	placementMu.Unlock()
	if nowMs()-*started > moveWindowMs {
		bad(w, "فرصت جابه‌جا کردن تموم شده.", 410)
		return
	}
	writeJSON(w, 200, map[string]int64{"moveStartedAt": *started})
}

// ── PATCH /api/item/{id} — move own item ───────────────────────────

func handleMoveItem(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !adminSignedIn(r) && rateLimited(r, "move", 20, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	v, tooLarge, ok := readJSONValue(r, maxJSONBody)
	if !ok {
		if tooLarge {
			bad(w, "پیام خیلی بلنده.", 413)
		} else {
			bad(w, "درخواست نامعتبره.", 400)
		}
		return
	}
	b, isObj := jsonObject(v)
	if !isObj {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	x, okX := inUnit(b["x"])
	y, okY := inUnit(b["y"])
	if !okX || !okY {
		bad(w, "جای نامعتبر.", 400)
		return
	}
	// Identity from the guest cookie; a fresh mint never matches and this
	// route never sends Set-Cookie.
	guestIDVal, _ := guestID(r)
	guestHash := hashToken(guestIDVal)

	placementMu.Lock()
	item := getItemForMove(id)
	if item == nil {
		placementMu.Unlock()
		bad(w, "این چیزی پیدا نشد.", 404)
		return
	}
	if item.GuestHash == nil || *item.GuestHash != guestHash {
		placementMu.Unlock()
		bad(w, "این مال تو نیست.", 403)
		return
	}
	// The window starts when the guest presses «جابه‌جاش کن» (move-start),
	// not at placement. A never-started item may still move inside the
	// old placement window, so a client from before this change works.
	windowFrom := item.CreatedAt
	if item.MoveStartedAt != nil {
		windowFrom = *item.MoveStartedAt
	}
	if nowMs()-windowFrom > moveWindowMs {
		placementMu.Unlock()
		bad(w, "فرصت جابه‌جا کردن تموم شده.", 410)
		return
	}
	sx, sy, _ := nearestFreeSpot(x, y, publicItemsOn(sqldb, item.SofrehID, false), id)
	err := moveItem(id, sx, sy)
	placementMu.Unlock()
	if err != nil {
		w.WriteHeader(500)
		return
	}
	boardCacheBust(item.SofrehID)
	writeJSON(w, 200, map[string]float64{"x": sx, "y": sy})
}

// ── DELETE /api/item/{id} — delete own item ────────────────────────
//
// The guest who placed an item can take it back: the row (sealed
// letter, voice note, attachment) is erased for good and the
// one-per-guest slot frees up, so they can place again. Identity is
// the guest cookie hash, exactly like the move route; nobody can
// delete another guest's item, and there is no time window. The
// sofreh owner (live owner session for the item's sofreh group) can
// also delete any item placed on their sofreh, e.g. an offensive
// one; the UI asks them to confirm first.

func handleDeleteItem(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	placementMu.Lock()
	itemSofreh, itemFound := itemSofrehID(id)
	isOwner := itemFound && hasGroupSession(itemSofreh, readCookie(r, ownerCookie))
	if isOwner {
		if rateLimited(r, "owner-delete-item", 120, 10*60*1000) {
			placementMu.Unlock()
			bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
			return
		}
		sofrehID, objects, found := deleteItemAsOwner(id)
		placementMu.Unlock()
		if !found {
			bad(w, "این چیزی پیدا نشد.", 404)
			return
		}
		eraseStoredObjects(objects)
		boardCacheBust(sofrehID)
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	placementMu.Unlock()
	if !adminSignedIn(r) && rateLimited(r, "move", 20, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	guestIDVal, _ := guestID(r)
	guestHash := hashToken(guestIDVal)
	placementMu.Lock()
	sofrehID, objects, found, owned := deleteOwnItem(id, guestHash)
	placementMu.Unlock()
	if !found {
		bad(w, "این چیزی پیدا نشد.", 404)
		return
	}
	if !owned {
		bad(w, "این مال تو نیست.", 403)
		return
	}
	eraseStoredObjects(objects)
	boardCacheBust(sofrehID)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// ── PATCH /api/item/{id}/letter — edit own letter ──────────────────
//
// The guest who placed an item can rewrite or append to its letter
// (and name), and delete/replace its voice note and picture, until
// unlock. New text/media are sealed in the guest browser to the owner
// public key, exactly like placement; the server never sees them on
// an E2E sofreh. Identity is the guest cookie hash. After unlock
// everything is frozen: the owner may already have read it, so edits
// return 410. Accepts JSON (letter only) or multipart (with media).

func handleEditLetter(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if nowMs() >= unlockAtMs {
		bad(w, "نامه‌ها باز شدن و دیگه نمی‌شه ویرایششون کرد.", 410)
		return
	}
	if !adminSignedIn(r) && rateLimited(r, "move", 20, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	var b map[string]any
	var file, audio, video *formFile
	var audioMeta, videoMeta, fileMeta any
	if strings.Contains(r.Header.Get("Content-Type"), "multipart/form-data") {
		if formReadsInFlight.Add(1) > maxFormReads {
			formReadsInFlight.Add(-1)
			bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
			return
		}
		form, tooLarge, ok := readFormCapped(r, int64(maxVideoSealed+maxAudioSealed+maxPicSealed)+200_000)
		formReadsInFlight.Add(-1)
		if !ok {
			if tooLarge {
				bad(w, "پیام خیلی بلنده.", 413)
			} else {
				bad(w, "درخواست نامعتبره.", 400)
			}
			return
		}
		parseJSONField := func(k string) any {
			raw := form.get(k)
			if raw == "" {
				return nil
			}
			var v any
			if err := json.Unmarshal([]byte(raw), &v); err != nil {
				return nil
			}
			return v
		}
		b = map[string]any{
			"guest":         formFieldOrNil(form, "guest"),
			"enc":           parseJSONField("enc"),
			"message":       formFieldOrNil(form, "message"),
			"appendEnc":     parseJSONField("appendEnc"),
			"appendMessage": formFieldOrNil(form, "appendMessage"),
			"audioAction":   formFieldOrNil(form, "audioAction"),
			"videoAction":   formFieldOrNil(form, "videoAction"),
			"fileAction":    formFieldOrNil(form, "fileAction"),
		}
		audioMeta = parseJSONField("audioEnc")
		videoMeta = parseJSONField("videoEnc")
		fileMeta = parseJSONField("fileEnc")
		file = form.files["file"]
		audio = form.files["audio"]
		video = form.files["video"]
	} else {
		v, tooLarge, ok := readJSONValue(r, maxJSONBody)
		if !ok {
			if tooLarge {
				bad(w, "پیام خیلی بلنده.", 413)
			} else {
				bad(w, "درخواست نامعتبره.", 400)
			}
			return
		}
		obj, isObj := jsonObject(v)
		if !isObj {
			bad(w, "درخواست نامعتبره.", 400)
			return
		}
		b = obj
	}
	guest, ok := cleanName(b["guest"])
	if !ok {
		bad(w, "اسمت رو بنویس، حداکثر ۴۰ حرف.", 400)
		return
	}
	action := func(k string) (string, bool) {
		v, _ := b[k].(string)
		if v == "" {
			return "keep", true
		}
		return v, v == "keep" || v == "delete" || v == "replace"
	}
	audioAction, okA := action("audioAction")
	fileAction, okF := action("fileAction")
	videoAction, okV := action("videoAction")
	if !okV || !okA || !okF {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	// The sofreh decides sealing: look it up through the item, and
	// check ownership before any new media bytes are stored.
	var sofrehID string
	var gh *string
	{
		var ghv sql.NullString
		if err := sqldb.QueryRow("SELECT sofreh_id, guest_hash FROM item WHERE id = ?", id).Scan(&sofrehID, &ghv); err != nil {
			bad(w, "این چیزی پیدا نشد.", 404)
			return
		}
		if ghv.Valid {
			gh = &ghv.String
		}
	}
	guestIDVal, _ := guestID(r)
	guestHash := hashToken(guestIDVal)
	if gh == nil || *gh != guestHash {
		bad(w, "این مال تو نیست.", 403)
		return
	}
	sofreh := getSofreh(sofrehID)
	if sofreh == nil {
		bad(w, "این سفره پیدا نشد.", 404)
		return
	}
	// Letter: append chunk wins when present; else a full replace;
	// else keep (name/media-only edit).
	mode := "keep"
	var message string
	var encStr *string
	sealCheck := func(v any) (*string, bool) {
		sealed, ok := isSealed(v)
		if !ok {
			return nil, false
		}
		s, _ := json.Marshal(sealed)
		es := string(s)
		return &es, true
	}
	if b["appendEnc"] != nil || b["appendMessage"] != nil {
		mode = "append"
		if sofreh.PubKey != nil {
			es, ok := sealCheck(b["appendEnc"])
			if !ok {
				bad(w, "پیام رمزنگاری نشده. صفحه رو دوباره باز کن.", 400)
				return
			}
			encStr = es
		} else {
			text, ok := cleanText(b["appendMessage"], 20000, true)
			if !ok {
				bad(w, "یه پیام بنویس، حداکثر ۲۰٬۰۰۰ حرف.", 400)
				return
			}
			message = text
		}
	} else if b["enc"] != nil || b["message"] != nil {
		mode = "replace"
		if sofreh.PubKey != nil {
			es, ok := sealCheck(b["enc"])
			if !ok {
				bad(w, "پیام رمزنگاری نشده. صفحه رو دوباره باز کن.", 400)
				return
			}
			encStr = es
		} else {
			text, ok := cleanText(b["message"], 20000, true)
			if !ok {
				bad(w, "یه پیام بنویس، حداکثر ۲۰٬۰۰۰ حرف.", 400)
				return
			}
			message = text
		}
	}
	// New media: same gates and sealed caps as placement.
	var newVideoStored, newVideoEnc, newAudioStored, newAudioEnc, newFileStored, newFileEnc *string
	var newFileSize *int64
	var newFileS3Key string
	cleanupNew := func() {
		if newVideoStored != nil {
			_ = os.Remove(filepath.Join(videoDir(), *newVideoStored))
		}
		if newFileStored != nil {
			_ = os.Remove(filepath.Join(fileDir(), *newFileStored))
		}
		if newFileS3Key != "" {
			_ = deleteS3Object(newFileS3Key)
		}
		if newAudioStored != nil {
			_ = os.Remove(filepath.Join(audioDir(), *newAudioStored))
		}
	}
	if audioAction == "replace" {
		if sofreh.PubKey == nil {
			bad(w, "روی این سفره نمی‌شه صدا ضبط کرد.", 400)
			return
		}
		if !audioEnabled() {
			bad(w, "ضبط صدا فعلاً خاموشه.", 400)
			return
		}
		meta, metaOK := isAudioEnc(audioMeta)
		if audio == nil || !metaOK {
			bad(w, "صدا کامل نیست. دوباره ضبط کن.", 400)
			return
		}
		if len(audio.data) == 0 || len(audio.data) > maxAudioSealed {
			bad(w, "صدا باید کمتر از ۱ مگابایت باشه.", 413)
			return
		}
		stored := newHex(16)
		encJSON, _ := json.Marshal(meta)
		es := string(encJSON)
		newAudioStored, newAudioEnc = &stored, &es
		if err := os.MkdirAll(audioDir(), 0o755); err != nil {
			w.WriteHeader(500)
			return
		}
		if err := os.WriteFile(filepath.Join(audioDir(), stored), audio.data, 0o644); err != nil {
			w.WriteHeader(500)
			return
		}
	}
	if fileAction == "replace" {
		if !fileUploadEnabled() || sofreh.PubKey == nil {
			bad(w, "روی این سفره نمی‌شه عکس ضمیمه کرد.", 400)
			return
		}
		meta, metaOK := isFileEnc(fileMeta)
		if file == nil || !metaOK {
			bad(w, "عکس رمزنگاری نشده. صفحه رو دوباره باز کن.", 400)
			return
		}
		if len(file.data) == 0 || len(file.data) > maxPicSealed {
			cleanupNew()
			bad(w, "عکس باید کمتر از ۱ مگابایت باشه.", 413)
			return
		}
		stored := newHex(16)
		sz := int64(len(file.data))
		encJSON, _ := json.Marshal(meta)
		es := string(encJSON)
		newFileStored, newFileSize, newFileEnc = &stored, &sz, &es
		if err := os.MkdirAll(fileDir(), 0o755); err != nil {
			cleanupNew()
			w.WriteHeader(500)
			return
		}
		if err := os.WriteFile(filepath.Join(fileDir(), stored), file.data, 0o644); err != nil {
			cleanupNew()
			w.WriteHeader(500)
			return
		}
		if s3Enabled() {
			if putS3Object("files/"+stored, file.data, "application/octet-stream") {
				newFileS3Key = "files/" + stored
			} else {
				log.Printf("[s3] attachment upload failed, keeping local copy")
			}
		}
	}
	if videoAction == "replace" {
		meta, valid := isVideoEnc(videoMeta)
		if sofreh.PubKey == nil || !videoEnabledForSofreh(sofrehID) || !valid || video == nil {
			cleanupNew()
			bad(w, "پیام ویدیویی معتبر نیست یا ضبط ویدیو فعلاً خاموشه.", 400)
			return
		}
		if len(video.data) == 0 || len(video.data) > maxVideoSealed {
			cleanupNew()
			bad(w, "ویدیو باید حداکثر ۳ مگابایت باشه.", 413)
			return
		}
		newVideoStored, newVideoEnc = storeVideo(video, meta)
		if newVideoStored == nil {
			cleanupNew()
			w.WriteHeader(500)
			return
		}
	}
	placementMu.Lock()
	pageID, old, hasVideo, hasAudio, hasFile, found, owned := editOwnItem(id, guestHash, editOwnItemInput{
		Guest: guest, LetterMode: mode, Message: message, Enc: encStr,
		AudioAction: audioAction, AudioStored: newAudioStored, AudioEnc: newAudioEnc,
		VideoAction: videoAction, VideoStored: newVideoStored, VideoEnc: newVideoEnc,
		FileAction: fileAction, FileStored: newFileStored, FileSize: newFileSize, FileEnc: newFileEnc,
	})
	placementMu.Unlock()
	if !found {
		cleanupNew()
		bad(w, "این چیزی پیدا نشد.", 404)
		return
	}
	if !owned {
		cleanupNew()
		bad(w, "این مال تو نیست.", 403)
		return
	}
	eraseStoredObjects(old)
	boardCacheBust(pageID)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{"ok": true, "guest": guest, "hasVideo": hasVideo, "hasAudio": hasAudio, "hasFile": hasFile})
}

// ── GET /api/design/{key}?w= — carpet raster ───────────────────────

// Pre-rendered from the Node build (sharp WebP q80, texture only above
// 240px) so the Go binary serves byte-identical rasters.
var (
	//go:embed designs/*.webp
	designFS embed.FS
)

func handleDesign(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("key")
	if !carpets[key] {
		w.WriteHeader(404)
		return
	}
	width := 1080.0
	if vals, present := r.URL.Query()["w"]; present && len(vals) > 0 {
		width = jsNumber(vals[0])
	}
	if width != 240 && width != 540 && width != 1080 {
		w.WriteHeader(400)
		return
	}
	body, err := designFS.ReadFile("designs/" + key + "-" + strconv.Itoa(int(width)) + ".webp")
	if err != nil {
		w.WriteHeader(404)
		return
	}
	w.Header().Set("Content-Type", "image/webp")
	w.Header().Set("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800")
	writeImage(w, body)
}

// ── GET /api/item-art/{kind} — gift art SVG ────────────────────────

// Pre-rendered from the Node art components (items.tsx itemArtSvg) so the
// Go binary serves byte-identical SVGs.
var (
	//go:embed itemart/*.svg
	itemArtFS embed.FS
)

var itemKinds = map[string]bool{
	"watermelon": true, "pomegranate": true, "ajil": true, "tangerine": true,
	"persimmon": true, "beetroot": true, "candle": true, "tea": true,
	"teaglass": true, "divan": true,
	"shirini": true, "basloogh": true, "masghati": true,
	"pumpkin": true, "termeh": true, "chocolate": true,
	"pinecone": true, "flowerpot": true,
}

func handleItemArt(w http.ResponseWriter, r *http.Request) {
	kind := r.PathValue("kind")
	if !itemKinds[kind] {
		w.WriteHeader(404)
		return
	}
	// Admin-uploaded artwork wins over the built-in drawing.
	if body, ct, ok := customItemArt(kind); ok {
		w.Header().Set("Content-Type", ct)
		w.Header().Set("Content-Security-Policy", "default-src 'none'; img-src data:; frame-ancestors 'none'")
		w.Header().Set("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800")
		writeImage(w, body)
		return
	}
	body, err := itemArtFS.ReadFile("itemart/" + kind + ".svg")
	if err != nil {
		w.WriteHeader(404)
		return
	}
	w.Header().Set("Content-Type", "image/svg+xml")
	// chocolate (قندون شکلات) and flowerpot (گل و گلدون) are raster cutouts embedded as
	// data: URIs; the global API CSP (default-src 'none') would block them.
	w.Header().Set("Content-Security-Policy", "default-src 'none'; img-src data:; frame-ancestors 'none'")
	w.Header().Set("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800")
	writeImage(w, body)
}

// ── GET /manifest.webmanifest ──────────────────────────────────────

// Root manifest, byte-identical to Node's src/app/manifest.ts
// response (529 bytes, keys sorted as Next serializes them).
const rootManifest = `{"background_color":"#0d0a08","description":"سفرهٔ یلداتو بنداز، بقیه برات بچیننش.","dir":"rtl","display":"standalone","icons":[{"sizes":"192x192","src":"/icons/icon-192.png","type":"image/png"},{"sizes":"512x512","src":"/icons/icon-512.png","type":"image/png"},{"purpose":"maskable","sizes":"512x512","src":"/icons/icon-maskable-512.png","type":"image/png"}],"lang":"fa","name":"سفره‌مو بچین","scope":"/","short_name":"سفره‌مو بچین","start_url":"/","theme_color":"#0d0a08"}`

func handleRootManifest(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/manifest+json")
	w.WriteHeader(200)
	_, _ = w.Write([]byte(rootManifest))
}

// ── GET /s/{id}/manifest.webmanifest ───────────────────────────────

func handleManifest(w http.ResponseWriter, r *http.Request) {
	sofreh := getSofreh(r.PathValue("id"))
	if sofreh == nil {
		w.Header().Set("Content-Type", "text/plain;charset=UTF-8")
		w.WriteHeader(404)
		_, _ = w.Write([]byte("not found"))
		return
	}
	type icon struct {
		Src     string `json:"src"`
		Sizes   string `json:"sizes"`
		Type    string `json:"type"`
		Purpose string `json:"purpose,omitempty"`
	}
	manifest := struct {
		Name            string `json:"name"`
		ShortName       string `json:"short_name"`
		Description     string `json:"description"`
		StartURL        string `json:"start_url"`
		Scope           string `json:"scope"`
		Display         string `json:"display"`
		BackgroundColor string `json:"background_color"`
		ThemeColor      string `json:"theme_color"`
		Lang            string `json:"lang"`
		Dir             string `json:"dir"`
		Icons           []icon `json:"icons"`
	}{
		Name:            "سفرهٔ " + sofreh.Name,
		ShortName:       sofreh.Name,
		Description:     "سفرهٔ یلدای " + sofreh.Name + " رو ببین.",
		StartURL:        "/s/" + sofreh.ID,
		Scope:           "/s/" + sofreh.ID + "/",
		Display:         "standalone",
		BackgroundColor: "#0d0a08",
		ThemeColor:      "#0d0a08",
		Lang:            "fa",
		Dir:             "rtl",
		Icons: []icon{
			{Src: "/icons/icon-192.png", Sizes: "192x192", Type: "image/png"},
			{Src: "/icons/icon-512.png", Sizes: "512x512", Type: "image/png"},
			{Src: "/icons/icon-maskable-512.png", Sizes: "512x512", Type: "image/png", Purpose: "maskable"},
		},
	}
	w.Header().Set("Content-Type", "application/manifest+json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(200)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(manifest)
}

// ── POST /api/sofreh/{id}/owner/hide-names ─────────────────────────

func handleHideNames(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if getSofreh(id) == nil || !hasGroupSession(id, readCookie(r, ownerCookie)) {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 401, map[string]string{"error": "وارد نشده‌ای."})
		return
	}
	if rateLimited(r, "owner-settings", 60, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	v, tooLarge, ok := readJSONValue(r, maxJSONBody)
	if !ok {
		if tooLarge {
			bad(w, "پیام خیلی بلنده.", 413)
		} else {
			bad(w, "درخواست نامعتبره.", 400)
		}
		return
	}
	b, isObj := jsonObject(v)
	hide, isBool := b["hideNames"].(bool)
	if !isObj || !isBool {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{"ok": true, "hideNames": setHideNames(id, hide)})
}

// ── POST /api/sofreh/{id}/owner/rename ─────────────────────────────
//
// The owner renames their sofreh; every page of the chain takes the
// new name. Same session gate and name rules as creation.

func handleOwnerRename(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if getSofreh(id) == nil || !hasGroupSession(id, readCookie(r, ownerCookie)) {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 401, map[string]string{"error": "وارد نشده‌ای."})
		return
	}
	if rateLimited(r, "owner-settings", 60, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	v, tooLarge, ok := readJSONValue(r, maxJSONBody)
	if !ok {
		if tooLarge {
			bad(w, "پیام خیلی بلنده.", 413)
		} else {
			bad(w, "درخواست نامعتبره.", 400)
		}
		return
	}
	b, isObj := jsonObject(v)
	name, nameOK := cleanName(b["name"])
	if !isObj || !nameOK {
		bad(w, "اسم سفره رو درست بنویس.", 400)
		return
	}
	if !renameSofreh(id, name) {
		bad(w, "اسم عوض نشد، دوباره امتحان کن.", 500)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{"ok": true, "name": name})
}

// ── POST /api/sofreh/{id}/owner/delete ────────────────────────────

// handleOwnerDelete: the owner deletes their whole logical sofreh.
// It stays restorable for one day, then is purged for good. A live owner session is not enough on its own: the password
// (as the derived authKey, like login) must be re-entered, so a
// borrowed unlocked phone cannot wipe the sofreh. The login lockout
// covers password guessing here too.
func handleOwnerDelete(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	token := readCookie(r, ownerCookie)
	sessionID := sessionSofreh(token)
	w.Header().Set("Cache-Control", "no-store")
	if getSofreh(id) == nil || sessionID == nil || groupIDOf(*sessionID) != groupIDOf(id) {
		writeJSON(w, 401, map[string]string{"error": "وارد نشده‌ای."})
		return
	}
	if rateLimited(r, "owner-delete", 10, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	if loginLocked(r, id) {
		bad(w, loginLockedMsg, 429)
		return
	}
	v, tooLarge, ok := readJSONValue(r, maxJSONBody)
	if !ok {
		if tooLarge {
			bad(w, "پیام خیلی بلنده.", 413)
		} else {
			bad(w, "درخواست نامعتبره.", 400)
		}
		return
	}
	b, _ := jsonObject(v)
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

	placementMu.Lock()
	deleted := softDeleteSofrehGroup(id, nowMs())
	placementMu.Unlock()
	if !deleted {
		bad(w, "حذف نشد، دوباره امتحان کن.", 500)
		return
	}
	setCookie(w, ownerCookie, "", 0)
	writeJSON(w, 200, map[string]any{"ok": true, "restoreUntil": nowMs() + deleteGraceMs})
}

// eraseStoredObjects removes purged bytes from disk and S3. Failures
// only orphan an unreachable object, so they never fail a request.
func eraseStoredObjects(objects []storedObject) {
	for _, obj := range objects {
		if err := os.Remove(obj.Local); err != nil && !os.IsNotExist(err) {
			log.Printf("[delete] local object removal failed")
		}
		if s3Enabled() && !deleteS3Object(obj.Key) {
			log.Printf("[delete] s3 object removal failed")
		}
	}
}

// ── POST /api/sofreh/{id}/owner/restore ───────────────────────────

// handleOwnerRestore: within the grace day, the owner brings a
// deleted sofreh back with their password (authKey, like login; no
// session exists any more). Past grace the sofreh is purged on the
// spot and the answer is 410.
func handleOwnerRestore(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	w.Header().Set("Cache-Control", "no-store")
	deletedAt := deletedAtOf(id)
	if deletedAt == 0 {
		bad(w, "این سفره پیدا نشد.", 404)
		return
	}
	if rateLimited(r, "owner-restore", 10, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	if loginLocked(r, id) {
		bad(w, loginLockedMsg, 429)
		return
	}
	v, tooLarge, ok := readJSONValue(r, maxJSONBody)
	if !ok {
		if tooLarge {
			bad(w, "پیام خیلی بلنده.", 413)
		} else {
			bad(w, "درخواست نامعتبره.", 400)
		}
		return
	}
	b, _ := jsonObject(v)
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
	if nowMs() > deletedAt+deleteGraceMs {
		purgeExpiredDeleted(nowMs())
		bad(w, "مهلت برگردوندن این سفره تموم شده و برای همیشه پاک شده.", 410)
		return
	}
	placementMu.Lock()
	restored := restoreSofrehGroup(id)
	placementMu.Unlock()
	if !restored {
		bad(w, "برنگشت، دوباره امتحان کن.", 500)
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// ── GET /api/item/{id}/audio — sealed voice (owner, after unlock) ──

func handleItemAudio(w http.ResponseWriter, r *http.Request) {
	handleItemMedia(w, r, false)
}
func handleItemVideo(w http.ResponseWriter, r *http.Request) {
	handleItemMedia(w, r, true)
}
func storeVideo(video *formFile, meta VideoEnc) (*string, *string) {
	stored := newHex(16)
	path := filepath.Join(videoDir(), stored)
	if err := os.WriteFile(path, video.data, 0o644); err != nil {
		_ = os.Remove(path)
		return nil, nil
	}
	enc, _ := json.Marshal(meta)
	es := string(enc)
	return &stored, &es
}
func handleItemMedia(w http.ResponseWriter, r *http.Request, video bool) {
	prefix, dir := "audio/", audioDir()
	if video {
		prefix, dir = "video/", videoDir()
	}
	item := getItemMedia(r.PathValue("id"), video)
	if item == nil {
		w.WriteHeader(404)
		return
	}
	// Session before the missing/reported/unlock checks: an unauthenticated
	// caller always gets the same 401 for an existing item.
	if !hasGroupSession(item.SofrehID, readCookie(r, ownerCookie)) {
		w.WriteHeader(401)
		return
	}
	if rateLimited(r, "item-dl", 60, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	if item.Stored == nil || item.Enc == nil || item.Reported != 0 {
		w.WriteHeader(404)
		return
	}
	if nowMs() < unlockAtMs {
		w.WriteHeader(404)
		return
	}
	if !fileStoredRe.MatchString(*item.Stored) {
		w.WriteHeader(404)
		return
	}
	body, ok := storedBytes(prefix+*item.Stored, filepath.Join(dir, *item.Stored))
	if !ok {
		w.WriteHeader(404)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(200)
	_, _ = w.Write(body)
}

// ── POST /api/contact — support message ────────────────────────────

func handleContact(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "contact", 5, 60*60*1000) {
		bad(w, "چند بار پیام فرستادی. یه ساعت دیگه دوباره امتحان کن.", 429)
		return
	}
	v, tooLarge, ok := readJSONValue(r, maxJSONBody)
	if !ok {
		if tooLarge {
			bad(w, "پیام خیلی بلنده.", 413)
		} else {
			bad(w, "درخواست نامعتبره.", 400)
		}
		return
	}
	b, isObj := jsonObject(v)
	if !isObj {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	if jsTruthy(b["website"]) {
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	raw := b["contact"]
	if raw == nil {
		raw = b["telegram"]
	}
	cleaned, cleanedOK := cleanText(raw, 100, false)
	if rawStr, isStr := raw.(string); isStr && strings.TrimSpace(rawStr) != "" && !cleanedOK {
		bad(w, "راه ارتباطی خیلی بلنده.", 400)
		return
	}
	var telegram *string
	if cleanedOK {
		telegram = normalizeTelegram(cleaned)
	}
	message, ok := cleanText(b["message"], 1000, true)
	if !ok {
		bad(w, "پیامت رو بنویس، حداکثر ۱۰۰۰ حرف.", 400)
		return
	}
	senderID, minted := contactID(r)
	if ticketSenderBlocked(hashToken(senderID), sessionSofreh(readCookie(r, ownerCookie))) {
		bad(w, "دسترسی باز کردن تیکت برای تو بسته شده.", 403)
		return
	}
	contact := ""
	if telegram == nil && cleanedOK {
		contact = cleaned
	}
	ticketID := addContact(contact, telegram, message, hashToken(senderID), sessionSofreh(readCookie(r, ownerCookie)))
	w.Header().Set("Cache-Control", "no-store")
	if minted {
		setCookie(w, contactCookie, senderID, contactMaxAge)
	}
	writeJSON(w, 200, map[string]any{"ok": true, "id": ticketID})
}

// ── Support tickets (chat threads) ─────────────────────────────────
//
// A ticket is a contact row; its chat bubbles live in contact_message.
// Identity is the contact cookie (same as before): a browser only ever
// sees and replies into its own tickets.

// GET /api/tickets — the caller's own tickets with their threads.
func handleMyTickets(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	token := readCookie(r, contactCookie)
	if len(token) != 32 || !isB64u(token, 32, 32) {
		writeJSON(w, 200, map[string]any{"tickets": []SenderContactMessage{}, "blocked": false})
		return
	}
	tickets := contactMessagesForSender(hashToken(token), 50)
	if tickets == nil {
		tickets = []SenderContactMessage{}
	}
	blocked := ticketSenderBlocked(hashToken(token), sessionSofreh(readCookie(r, ownerCookie)))
	writeJSON(w, 200, map[string]any{"tickets": tickets, "blocked": blocked})
}

// POST /api/tickets/{id}/messages — follow-up inside one own ticket.
func handleTicketFollowUp(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "ticket-followup", 30, 60*60*1000) {
		bad(w, "چند بار پیام فرستادی. یه ساعت دیگه دوباره امتحان کن.", 429)
		return
	}
	token := readCookie(r, contactCookie)
	if len(token) != 32 || !isB64u(token, 32, 32) {
		bad(w, "این تیکت پیدا نشد.", 404)
		return
	}
	v, tooLarge, ok := readJSONValue(r, maxJSONBody)
	if !ok {
		if tooLarge {
			bad(w, "پیام خیلی بلنده.", 413)
		} else {
			bad(w, "درخواست نامعتبره.", 400)
		}
		return
	}
	b, isObj := jsonObject(v)
	message, msgOK := cleanText(b["message"], 1000, true)
	if !isObj || !msgOK {
		bad(w, "پیامت رو بنویس، حداکثر ۱۰۰۰ حرف.", 400)
		return
	}
	switch addTicketMessage(r.PathValue("id"), hashToken(token), message) {
	case ticketMsgClosed:
		bad(w, "این مکالمه بسته شده و نمی‌شه توش پیام فرستاد.", 403)
		return
	case ticketMsgNotFound:
		bad(w, "این تیکت پیدا نشد.", 404)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// ── POST /api/sofreh/{id}/owner/design ─────────────────────────────
//
// Owner changes the carpet design or uploads a new photo; every page
// of the group takes it. Same session gate as rename.
func handleOwnerDesign(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if getSofreh(id) == nil || !hasGroupSession(id, readCookie(r, ownerCookie)) {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 401, map[string]string{"error": "وارد نشده‌ای."})
		return
	}
	if rateLimited(r, "owner-settings", 60, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	form, tooLarge, ok := readFormCapped(r, maxUpload+100_000)
	if !ok {
		if tooLarge {
			bad(w, "عکس باید کمتر از ۲ مگابایت باشه.", 413)
		} else {
			bad(w, "درخواست نامعتبره.", 400)
		}
		return
	}
	design := form.get("design")
	var image *string
	if design == "upload" {
		file := form.files["image"]
		if file == nil || len(file.data) == 0 {
			bad(w, "یه عکس انتخاب کن.", 400)
			return
		}
		if len(file.data) > maxUpload {
			bad(w, "عکس باید کمتر از ۲ مگابایت باشه.", 413)
			return
		}
		imgName, err := processUpload(file.data)
		if err != nil {
			if errors.Is(err, errTooManyPixels) {
				bad(w, "عکس خیلی بزرگه؛ یه عکس کوچیک‌تر انتخاب کن.", 400)
			} else {
				bad(w, "فقط عکس (JPG، PNG یا WebP) قبوله.", 400)
			}
			return
		}
		image = &imgName
	} else if !carpets[design] {
		bad(w, "یه طرح انتخاب کن.", 400)
		return
	}
	if !setSofrehDesign(id, design, image) {
		bad(w, "طرح عوض نشد، دوباره امتحان کن.", 500)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{"ok": true, "design": design, "image": image})
}

// ── POST /api/sofreh/{id}/owner/username-share ─────────────────────
//
// Toggle for the @username share link. Default on for everyone.
func handleOwnerPublic(w http.ResponseWriter, r *http.Request) {
	// Opt-in for the public page. Opting in alone is not enough to
	// appear there: /api/public-page also requires a built-in design
	// and no custom image (see eligiblePublic in publicpage.go).
	handleOwnerVisibility(w, r, "public", setPublic)
}

func handleOwnerUsernameShare(w http.ResponseWriter, r *http.Request) {
	handleOwnerVisibility(w, r, "usernameShare", setUsernameShare)
}

func handleOwnerVisibility(w http.ResponseWriter, r *http.Request, key string, save func(string, bool) bool) {
	id := r.PathValue("id")
	if getSofreh(id) == nil || !hasGroupSession(id, readCookie(r, ownerCookie)) {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 401, map[string]string{"error": "وارد نشده‌ای."})
		return
	}
	if rateLimited(r, "owner-settings", 60, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	v, _, ok := readJSONValue(r, maxJSONBody)
	if !ok {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	b, isObj := jsonObject(v)
	on, isBool := b[key].(bool)
	if !isObj || !isBool {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	if !save(id, on) {
		bad(w, "ثبت نشد، دوباره امتحان کن.", 500)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{"ok": true, key: on})
}

// ── POST /api/sofreh/{id}/owner/language ───────────────────────────
//
// The owner picks the language guests see this sofreh in: "fa" (the
// default) or "en" for sharing with English-speaking guests. The
// home page and the owner page stay Persian either way.
func handleOwnerLanguage(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if getSofreh(id) == nil || !hasGroupSession(id, readCookie(r, ownerCookie)) {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 401, map[string]string{"error": "وارد نشده‌ای."})
		return
	}
	if rateLimited(r, "owner-settings", 60, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	v, _, ok := readJSONValue(r, maxJSONBody)
	if !ok {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	b, isObj := jsonObject(v)
	language, isStr := b["language"].(string)
	if !isObj || !isStr || (language != "fa" && language != "en") {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	if !setSofrehLanguage(id, language) {
		bad(w, "ثبت نشد، دوباره امتحان کن.", 500)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{"ok": true, "language": language})
}

// GET /api/username/resolve?username= — @username link target. Only
// resolves while the owner keeps username sharing on; no listing.
func handleUsernameResolve(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "username-resolve", 120, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	u, ok := normalizeExistingUsername(r.URL.Query().Get("username"))
	w.Header().Set("Cache-Control", "no-store")
	if !ok {
		bad(w, "این سفره پیدا نشد.", 404)
		return
	}
	id, name := sharedSofrehMeta(u)
	if id == "" {
		bad(w, "این سفره پیدا نشد.", 404)
		return
	}
	writeJSON(w, 200, map[string]string{"id": id, "name": name})
}

var carpetCache struct {
	sync.Mutex
	body  []byte
	until time.Time
}

func carpetJSON() ([]byte, error) {
	carpetCache.Lock()
	defer carpetCache.Unlock()
	if time.Now().Before(carpetCache.until) {
		return carpetCache.body, nil
	}
	list, err := publicSofrehs()
	if err != nil {
		return nil, err
	}
	body, err := json.Marshal(list)
	if err == nil {
		carpetCache.body = body
		carpetCache.until = time.Now().Add(5 * time.Second)
	}
	return body, err
}

// Giant sofreh canvas is disabled for now; servePublicSofrehs is kept for later.
func handlePublicSofrehs(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	bad(w, "پیدا نشد.", 404)
}

func servePublicSofrehs(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if rateLimited(r, "public-sofrehs", 120, 60000) {
		bad(w, "کمی بعد دوباره امتحان کن.", 429)
		return
	}
	body, err := carpetJSON()
	if err != nil {
		bad(w, "دریافت سفره‌ها ممکن نشد.", 500)
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=5")
	w.Header().Set("Content-Type", "application/json")
	w.Write(body)
}
