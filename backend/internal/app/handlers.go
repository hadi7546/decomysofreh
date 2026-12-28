package app

import (
	crand "crypto/rand"
	"encoding/json"
	"errors"
	"log"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync/atomic"
)

// 8 carpet designs (catalog.ts CARPETS); "upload" is the pseudo-design for
// a custom photo and is deliberately not in this map.
var carpets = map[string]bool{
	"toranj": true, "kashan": true, "qashqai": true, "termeh": true,
	"gelim": true, "lori": true, "balochi": true, "golvani": true,
}

var itemsKinds = map[string]bool{
	"watermelon": true, "pomegranate": true, "ajil": true, "tangerine": true,
	"persimmon": true, "beetroot": true, "candle": true, "tea": true,
	"teaglass": true, "divan": true, "shirini": true,
	"basloogh": true, "masghati": true, "pumpkin": true, "termeh": true,
	"chocolate": true, "pinecone": true, "flowerpot": true,
}

const (
	maxUpload   = 2 * 1024 * 1024
	maxJSONBody = 8000
)

// sofrehFull is the current cap message (api/sofreh/route.ts FULL); the
// parity spec's older string is superseded.
const sofrehFull = "متاسفانه برای انداختن سفره جدید جا نداریم."

const duplicateGuest = "تو قبلا به چیدن این سفره کمک کردی! سفره‌های دیگه‌ای رو پیدا کن."

// decodeJSONBody is kept for admin.go; public handlers use readJSONValue
// (streaming cap + Node typeof semantics) instead.
func decodeJSONBody(r *http.Request) map[string]any {
	var b map[string]any
	if err := json.NewDecoder(r.Body).Decode(&b); err != nil || b == nil {
		return nil
	}
	return b
}

func handleCreateSofreh(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "create", 10, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	// Streaming cap before parsing: a lying or absent Content-Length
	// cannot buffer an unbounded body. The cap check runs right after
	// parsing (it needs the referral code from the form) and before
	// any image work; createSofreh re-checks atomically at insert.
	form, tooLarge, ok := readFormCapped(r, maxUpload+100_000)
	if !ok {
		if tooLarge {
			bad(w, "عکس باید کمتر از ۲ مگابایت باشه.", 413)
		} else {
			bad(w, "درخواست نامعتبره.", 400)
		}
		return
	}
	// honeypot: bots fill every field, people never see this one
	if form.honeypot() {
		fb := make([]byte, 12)
		_, _ = crand.Read(fb)
		writeJSON(w, 200, map[string]string{"id": b64u(fb)})
		return
	}
	// Visitors arriving from a blocked site cannot create; the message
	// deliberately reads like the capacity cap.
	if referrerBlocked(form.get("refHost")) {
		bad(w, "ظرفیت پر شده", 409)
		return
	}
	// An admin referral link with slots left bypasses the full caps.
	if referralRemaining(form.get("referralCode")) == 0 {
		if gate, _ := checkCreationGate(); gate != gateOK {
			if gate == gateHourlyFull {
				bad(w, "ظرفیت این ساعت تکمیله، یکم دیگه دوباره امتحان کن.", 409)
			} else {
				bad(w, sofrehFull, 409)
			}
			return
		}
	}
	name, ok := cleanName(form.get("name"))
	if !ok {
		bad(w, "اسمت رو بنویس، حداکثر ۴۰ حرف.", 400)
		return
	}
	// Username is mandatory for new sofrehs and chosen by the owner;
	// sofrehs created before usernames keep working without one and
	// can claim one from the owner page.
	u, valid := normalizeUsername(form.get("username"))
	if !valid {
		bad(w, "یه نام کاربری انتخاب کن؛ ۵ تا ۳۰ حرف انگلیسی، عدد، نقطه، خط تیره یا آندرلاین.", 400)
		return
	}
	if !usernameAvailable(u) {
		bad(w, "این نام کاربری گرفته شده، یه دونه دیگه انتخاب کن.", 409)
		return
	}
	username := &u
	keys := Keys{
		KdfSalt: form.get("kdfSalt"), AuthKey: form.get("authKey"),
		PubKey: form.get("pubKey"), WrappedKey: form.get("wrappedKey"),
	}
	if !isSalt(keys.KdfSalt) || !isAuthKey(keys.AuthKey) || !isWrapped(keys.WrappedKey) {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	if _, err := importPublic(keys.PubKey); err != nil {
		bad(w, "درخواست نامعتبره.", 400)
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
	// Referral source (?from= forwarded by the form); unknown values count
	// as direct and never block creation.
	referrerID := resolveReferrer(form.get("from"))
	// Same-browser link for support: the contact cookie hash is stored
	// as creator_hash so admin can tie a later support message from
	// this browser to this sofreh. Minted here if absent.
	creatorID, mintedContact := contactID(r)
	// New sofrehs start private; the owner can opt in to the public
	// page later from settings (built-in designs only there).
	id, err := createSofreh(name, design, image, keys, referrerID, hashToken(creatorID), form.get("referralCode"), username, false)
	if err != nil {
		if errors.Is(err, errScryptBusy) {
			badScryptBusy(w)
			return
		}
		if errors.Is(err, errUsernameTaken) {
			bad(w, "این نام کاربری گرفته شده، یه دونه دیگه انتخاب کن.", 409)
			return
		}
		if errors.Is(err, errCapReached) {
			// Node does not clean up the uploaded image here either.
			bad(w, sofrehFull, 409)
			return
		}
		if errors.Is(err, errHourlyFull) {
			bad(w, "ظرفیت این ساعت تکمیله، یکم دیگه دوباره امتحان کن.", 409)
			return
		}
		w.WriteHeader(500)
		return
	}
	if mintedContact {
		setCookie(w, contactCookie, creatorID, contactMaxAge)
	}
	writeJSON(w, 200, map[string]any{"id": id, "username": username})
}

// GET /api/sofreh/{id}: guest view data. Node renders this server-side in
// s/[id]/page.tsx; this endpoint exposes the same data (sofreh + pages with
// public items + total count) for API completeness and testing.
func handleGetSofreh(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	s := getSofreh(id)
	if s == nil {
		bad(w, "این سفره پیدا نشد.", 404)
		return
	}
	type pageOut struct {
		Sofreh Sofreh       `json:"sofreh"`
		Items  []PublicItem `json:"items"`
	}
	pages := sofrehPages(id)
	out := make([]pageOut, 0, len(pages))
	total := 0
	for _, p := range pages {
		items := publicItems(p.ID, p.HideNames)
		total += len(items)
		out = append(out, pageOut{Sofreh: p, Items: items})
	}
	writeJSON(w, 200, map[string]any{"sofreh": s, "pages": out, "total": total})
}

func inUnit(v any) (float64, bool) {
	f, ok := v.(float64)
	if !ok || math.IsNaN(f) || f < 0 || f > 1 {
		return 0, false
	}
	return f, true
}

// Multipart bodies can be megabytes; bound how many are buffered at once
// so a burst of uploads cannot multiply into container-sized memory.
var formReadsInFlight atomic.Int32

const maxFormReads = 4

func handlePlaceItem(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	// A signed-in admin may place as many items as they want: no
	// one-per-guest limit and no placement rate limit. The session
	// cookie is validated server-side exactly like the admin routes.
	isAdmin := adminSignedIn(r)
	if !isAdmin && rateLimited(r, "item", 20, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	isForm := strings.Contains(r.Header.Get("Content-Type"), "multipart/form-data")
	// Permission BEFORE the body is read: multipart only exists for a file
	// attach or a voice note, so a sofreh that allows neither (or only the
	// 1MB voice note) never makes the server buffer a 10MB body first.
	sofreh := getSofreh(id)
	if sofreh == nil {
		bad(w, "این سفره پیدا نشد.", 404)
		return
	}
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	// Attachments are sealed to the owner public key in the guest
	// browser, so only E2E sofrehs can take one (like voice notes).
	allowFile := fileUploadEnabled() && sofreh.PubKey != nil
	allowAudio := sofreh.PubKey != nil && audioEnabled()
	allowVideo := sofreh.PubKey != nil && videoEnabledForSofreh(id)

	var b map[string]any
	var file, audio, video *formFile
	var audioMeta, videoMeta, fileMeta any
	if isForm {
		if !allowFile && !allowAudio && !allowVideo {
			bad(w, "روی این سفره نمی‌شه فایل ضمیمه کرد.", 400)
			return
		}
		capBytes := int64(maxAudioSealed+maxVideoSealed+maxPicSealed) + 200_000
		if formReadsInFlight.Add(1) > maxFormReads {
			formReadsInFlight.Add(-1)
			bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
			return
		}
		form, tooLarge, ok := readFormCapped(r, capBytes)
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
		num := func(k string) any {
			v, present := form.fields[k]
			if !present || v == "" {
				return nil
			}
			return jsNumber(v)
		}
		b = map[string]any{
			"kind":        formFieldOrNil(form, "kind"),
			"x":           num("x"),
			"y":           num("y"),
			"guest":       formFieldOrNil(form, "guest"),
			"enc":         parseJSONField("enc"),
			"message":     formFieldOrNil(form, "message"),
			"website":     formFieldOrNil(form, "website"),
			"paidOrderId": formFieldOrNil(form, "paidOrderId"),
			"paidToken":   formFieldOrNil(form, "paidToken"),
			"giftToken":   formFieldOrNil(form, "giftToken"),
		}
		if falRaw, present := form.fields["falId"]; present && falRaw != "" {
			b["falId"] = jsNumber(falRaw)
		}
		if form.files["website"] != nil {
			b["website"] = true // a File value is truthy in Node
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
	if jsTruthy(b["website"]) {
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	kind, _ := b["kind"].(string)
	if !itemsKinds[kind] {
		bad(w, "یه چیزی برای سفره‌ی یلدا انتخاب کن.", 400)
		return
	}
	// Paid items are fully off on an English sofreh: no new placement
	// by guest, gift link, or admin session while it is English.
	if _, isPaid := paidItemPrices()[kind]; isPaid && sofreh.Language == "en" {
		bad(w, "چیدنی‌های خاص روی سفره‌ی انگلیسی خاموشن.", 403)
		return
	}
	// Admin-disabled چیدنی: guests cannot place it anymore (already
	// placed ones stay). Admin session and gift links bypass, checked
	// where those are resolved below via giftToken presence.
	if !isAdmin && !itemPlaceable(kind) {
		if gt, _ := b["giftToken"].(string); gt == "" {
			bad(w, "این چیدنی فعلاً خاموشه، یه دونه دیگه انتخاب کن.", 403)
			return
		}
	}
	x, okX := inUnit(b["x"])
	y, okY := inUnit(b["y"])
	if !okX || !okY {
		bad(w, "جای نامعتبر.", 400)
		return
	}
	guest, ok := cleanName(b["guest"])
	if !ok {
		bad(w, "اسمت رو بنویس، حداکثر ۴۰ حرف.", 400)
		return
	}
	// E2E sofreh: only the sealed message is accepted, the server never sees the text
	var message string
	var encStr *string
	if sofreh.PubKey != nil {
		sealed, ok := isSealed(b["enc"])
		if !ok {
			bad(w, "پیام رمزنگاری نشده. صفحه رو دوباره باز کن.", 400)
			return
		}
		s, _ := json.Marshal(sealed)
		es := string(s)
		encStr = &es
	} else {
		text, ok := cleanText(b["message"], 20000, true)
		if !ok {
			bad(w, "یه پیام بنویس، حداکثر ۲۰٬۰۰۰ حرف.", 400)
			return
		}
		message = text
	}
	guestIDVal, newGuest := guestID(r)
	guestHash := hashToken(guestIDVal)
	// A gift link places one paid item for free. It is not the
	// recipient's own placement, so it neither needs a paid order nor
	// counts against (or is blocked by) one-item-per-guest.
	giftToken, _ := b["giftToken"].(string)
	var gift *giftState
	if giftToken != "" {
		gift = lookupGift(giftToken)
		if gift == nil || gift.Status != "open" {
			st := "missing"
			if gift != nil {
				st = gift.Status
			}
			bad(w, giftError(st), 410)
			return
		}
		if k, _ := b["kind"].(string); k != gift.Kind {
			bad(w, "این هدیه برای یه چیدنی دیگه‌ست.", 400)
			return
		}
		if gift.TargetGroupID != "" && gift.TargetGroupID != groupID {
			bad(w, "این لینک هدیه برای یه سفره‌ی دیگه‌ست.", 403)
			return
		}
	}
	if gift == nil && !isAdmin && guestItemInChain(groupID, guestHash) {
		bad(w, duplicateGuest, 409)
		return
	}
	itemGuestHash := guestHash
	if gift != nil {
		// Own hash per gift, so the unique (sofreh, guest) index never
		// collides with the recipient's own item on that page.
		itemGuestHash = "gift:" + gift.ID
	}
	paidOrderID, _ := b["paidOrderId"].(string)
	paidToken, _ := b["paidToken"].(string)
	_, isPaidKind := paidItemPrices()[kind]
	// In admin test mode the admin pays like a guest; outside it the
	// admin bypass stays.
	paidNeedsOrder := isPaidKind && (!isAdmin || paidTestModeFor(r)) && gift == nil
	if paidNeedsOrder {
		if !paidVisibleForSofreh(r, id) {
			bad(w, "چیدنی‌های خاص فعلاً خاموشن.", 403)
			return
		}
		if !paidOrderUsable(paidOrderID, paidToken, groupID, kind, guestHash) {
			bad(w, "این چیدنی پولیه؛ اول پرداختش کن.", 402)
			return
		}
	}
	var falID *int64
	if fv, present := b["falId"]; present && fv != nil {
		if kind != "divan" {
			bad(w, "فال فقط کنار دیوان حافظ گذاشته می‌شه.", 400)
			return
		}
		f, isNum := fv.(float64)
		if !isNum || math.IsNaN(f) || math.IsInf(f, 0) || math.Trunc(f) != f ||
			f > math.MaxInt32 || f < math.MinInt32 || !isGhazal(int(f)) {
			bad(w, "فال پیدا نشد، دوباره بگیر.", 400)
			return
		}
		n := int64(f)
		falID = &n
	}
	// A picture is accepted on an E2E sofreh while the admin toggle is
	// on, sealed in the guest browser to the owner public key (bytes and
	// name/mime/size metadata), at most maxPic of plaintext. The server
	// only ever stores ciphertext; plaintext attachments are rejected.
	// (Legacy plaintext rows from before this keep downloading for the
	// owner after unlock — see handleItemFile.)
	var fileEncVal *FileEnc
	if file != nil {
		if !allowFile {
			bad(w, "روی این سفره نمی‌شه عکس ضمیمه کرد.", 400)
			return
		}
		meta, metaOK := isFileEnc(fileMeta)
		if !metaOK {
			bad(w, "عکس رمزنگاری نشده. صفحه رو دوباره باز کن.", 400)
			return
		}
		if len(file.data) == 0 || len(file.data) > maxPicSealed {
			bad(w, "عکس باید کمتر از ۱ مگابایت باشه.", 413)
			return
		}
		fileEncVal = &meta
	}
	// A voice note is accepted only on an E2E sofreh, sealed in the guest
	// browser, while the admin toggle is on; at most maxAudioRaw of raw
	// audio (sealed cap maxAudioSealed). Unparseable audioEnc with no
	// audio part parses to null and is ignored, like Node.
	var audioEncVal *AudioEnc
	if audio != nil || jsTruthy(audioMeta) {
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
		audioEncVal = &meta
	}
	var videoEncVal *VideoEnc
	if video != nil || jsTruthy(videoMeta) {
		if sofreh.PubKey == nil {
			bad(w, "روی این سفره نمی‌شه ویدیو ضبط کرد.", 400)
			return
		}
		if !videoEnabledForSofreh(id) {
			bad(w, "ضبط ویدیو فعلاً خاموشه.", 400)
			return
		}
		meta, metaOK := isVideoEnc(videoMeta)
		if video == nil || !metaOK {
			bad(w, "ویدیو کامل نیست. دوباره ضبط کن.", 400)
			return
		}
		if len(video.data) == 0 || len(video.data) > maxVideoSealed {
			bad(w, "ویدیو باید کمتر از ۳ مگابایت باشه.", 413)
			return
		}
		videoEncVal = &meta
	}
	// Store file/audio under random hex names (never user-supplied names);
	// the original file name stays only in the DB. A write failure here
	// throws in Node (500, no cleanup of an already-written first file).
	var fName, fStored, fType, fEnc *string
	var fSize *int64
	var fS3Key string
	if file != nil && fileEncVal != nil {
		stored := newHex(16)
		sz := int64(len(file.data))
		encJSON, _ := json.Marshal(*fileEncVal)
		es := string(encJSON)
		// No plaintext name/type on the server: both live sealed in
		// file_enc.meta. file_size is the ciphertext length.
		fStored, fSize, fEnc = &stored, &sz, &es
		if err := os.MkdirAll(fileDir(), 0o755); err != nil {
			w.WriteHeader(500)
			return
		}
		if err := os.WriteFile(filepath.Join(fileDir(), stored), file.data, 0o644); err != nil {
			w.WriteHeader(500)
			return
		}
		// Upload the attachment to S3 now instead of waiting for the mirror
		// cron; the local copy above stays the fallback on failure.
		if s3Enabled() {
			ct := "application/octet-stream"
			if putS3Object("files/"+stored, file.data, ct) {
				fS3Key = "files/" + stored
			} else {
				log.Printf("[s3] attachment upload failed, keeping local copy")
			}
		}
	}
	var aStored, aEnc *string
	if audio != nil && audioEncVal != nil {
		stored := newHex(16)
		encJSON, _ := json.Marshal(*audioEncVal)
		es := string(encJSON)
		aStored, aEnc = &stored, &es
		if err := os.MkdirAll(audioDir(), 0o755); err != nil {
			w.WriteHeader(500)
			return
		}
		if err := os.WriteFile(filepath.Join(audioDir(), stored), audio.data, 0o644); err != nil {
			w.WriteHeader(500)
			return
		}
	}
	var vStored, vEnc *string
	cleanup := func() {
		if vStored != nil {
			_ = os.Remove(filepath.Join(videoDir(), *vStored))
		}
		if fStored != nil {
			_ = os.Remove(filepath.Join(fileDir(), *fStored))
		}
		if fS3Key != "" {
			_ = deleteS3Object(fS3Key)
		}
		if aStored != nil {
			_ = os.Remove(filepath.Join(audioDir(), *aStored))
		}
	}

	if videoEncVal != nil {
		vStored, vEnc = storeVideo(video, *videoEncVal)
		if vStored == nil {
			cleanup()
			w.WriteHeader(500)
			return
		}
	}
	// Atomic section: duplicate re-check + page pick + spot + insert,
	// serialized by placementMu (Node gets this from synchronous
	// execution). The earlier checks are only a fast path.
	placementMu.Lock()
	if paidNeedsOrder && !paidOrderUsable(paidOrderID, paidToken, groupID, kind, guestHash) {
		placementMu.Unlock()
		cleanup()
		bad(w, "پرداختت هنوز تأیید نشده؛ تا تأیید نشه نمی‌تونی بچینیش.", 402)
		return
	}
	if gift == nil && !isAdmin && guestItemInChainOn(sqldb, groupID, guestHash) {
		placementMu.Unlock()
		cleanup()
		bad(w, duplicateGuest, 409)
		return
	}
	// A full page spills over to the next one; a new page opens when the
	// chain runs out.
	targetID := id
	pages := sofrehPagesOn(sqldb, id)
	for n := 0; n < 100; n++ {
		if countItems(targetID) < maxItems {
			break
		}
		idx := -1
		for i, p := range pages {
			if p.ID == targetID {
				idx = i
				break
			}
		}
		if idx >= 0 && idx+1 < len(pages) {
			targetID = pages[idx+1].ID
			continue
		}
		created, err := createContinuation(*sofreh)
		if err != nil || created == "" {
			placementMu.Unlock()
			cleanup()
			bad(w, "این سفره دیگه جا نداره.", 409)
			return
		}
		boardCacheBust(id)
		targetID = created
		pages = sofrehPagesOn(sqldb, id)
	}
	if countItems(targetID) >= maxItems {
		placementMu.Unlock()
		cleanup()
		bad(w, "این سفره دیگه جا نداره.", 409)
		return
	}
	// Dropped on an occupied spot: slide to the nearest free one.
	sx, sy, nudged := nearestFreeSpot(x, y, publicItemsOn(sqldb, targetID, false), "")
	itemID, err := addItem(addItemInput{
		SofrehID: targetID, Kind: kind, X: sx, Y: sy, Guest: guest,
		Message: message, Enc: encStr, FalID: falID, GuestHash: itemGuestHash,
		FileName: fName, FileStored: fStored, FileSize: fSize, FileType: fType, FileEnc: fEnc,
		AudioStored: aStored, AudioEnc: aEnc, VideoStored: vStored, VideoEnc: vEnc, Admin: isAdmin && gift == nil,
	})
	if err == nil && gift != nil {
		_, _ = sqldb.Exec("UPDATE item SET gift_id=? WHERE id=?", gift.ID, itemID)
	}
	if err == nil && gift != nil && !consumeGift(gift.ID, itemID, targetID, guest) {
		_, _ = sqldb.Exec("DELETE FROM item WHERE id=?", itemID)
		boardCacheBust(targetID)
		placementMu.Unlock()
		cleanup()
		bad(w, "این هدیه قبلاً استفاده شده.", 410)
		return
	}
	if err == nil && paidNeedsOrder && !consumePaidOrder(paidOrderID, paidToken, groupID, kind, guestHash, itemID) {
		_, _ = sqldb.Exec("DELETE FROM item WHERE id=?", itemID)
		boardCacheBust(targetID)
		placementMu.Unlock()
		cleanup()
		bad(w, "پرداختت هنوز تأیید نشده؛ تا تأیید نشه نمی‌تونی بچینیش.", 402)
		return
	}
	placementMu.Unlock()
	if err != nil {
		cleanup()
		if strings.Contains(err.Error(), "UNIQUE") {
			bad(w, duplicateGuest, 409)
			return
		}
		w.WriteHeader(500)
		return
	}
	boardCacheBust(targetID)
	// Tell the owner a new item landed (admin placements stay quiet).
	if !isAdmin {
		go notifyOwnerPush(groupID, guest, sofreh.HideNames, groupID)
	}
	resp := map[string]any{
		"id": itemID, "sofrehId": targetID, "x": sx, "y": sy,
		"nudged": nudged, "file": nil,
	}
	if file != nil && fSize != nil {
		resp["file"] = map[string]any{"size": *fSize}
	}
	if newGuest {
		setCookie(w, guestCookie, guestIDVal, guestMaxAge)
	}
	writeJSON(w, 200, resp)
}

// formFieldOrNil mirrors form.get: the text value, or null when the field
// is absent or arrived as a file part.
func formFieldOrNil(form *parsedForm, k string) any {
	if v, present := form.fields[k]; present {
		return v
	}
	return nil
}

func handleOwnerLoginKDF(w http.ResponseWriter, r *http.Request) {
	keys := ownerKeys(r.PathValue("id"))
	if keys == nil {
		bad(w, "این سفره پیدا نشد.", 404)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{"kdfSalt": keys.KdfSalt, "iterations": kdfIters})
}

const wrongPass = "رمز درست نیست."
const loginLockedMsg = "چند بار رمز اشتباه زدی. ۱۵ دقیقه دیگه دوباره امتحان کن."

func handleOwnerLogin(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	// Lock checked before the body is read.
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
	sofreh := getSofreh(id)
	keys := ownerKeys(id)
	if sofreh == nil || keys == nil {
		bad(w, "این سفره پیدا نشد.", 404)
		return
	}
	if v == nil {
		// JSON null body: wrong-password answer, no fail recorded.
		bad(w, wrongPass, 401)
		return
	}
	b, _ := jsonObject(v)
	if b == nil {
		b = map[string]any{} // scalar body: field reads are undefined
	}
	// The attempt is reserved (and counts toward the lock) BEFORE the
	// scrypt, so parallel guesses cannot all pass the lock check.
	// Success clears the reservation; failure leaves it as the fail.
	if keys.KdfSalt != nil {
		// E2E sofreh: only authKey is accepted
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
	} else {
		// Legacy sofreh: raw password once, then switch to keys and seal
		// old messages. Password shape: string of at most 200 chars
		// (UTF-16 code units, like JS .length).
		password, isStr := b["password"].(string)
		if !isStr || utf16Len(password) > 200 {
			noteLoginFail(r, id)
			bad(w, wrongPass, 401)
			return
		}
		stamp, ok := beginLoginAttempt(r, id)
		if !ok {
			bad(w, loginLockedMsg, 429)
			return
		}
		okPass, passErr := checkPassword(r.Context(), id, password)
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
		setup, _ := b["setup"].(map[string]any)
		k := Keys{
			KdfSalt:    strVal(setup["kdfSalt"]),
			AuthKey:    strVal(setup["authKey"]),
			PubKey:     strVal(setup["pubKey"]),
			WrappedKey: strVal(setup["wrappedKey"]),
		}
		if !isSalt(k.KdfSalt) || !isAuthKey(k.AuthKey) || !isWrapped(k.WrappedKey) {
			bad(w, "درخواست نامعتبره.", 400)
			return
		}
		if _, err := importPublic(k.PubKey); err != nil {
			bad(w, "درخواست نامعتبره.", 400)
			return
		}
		if err := migrateSofreh(id, k); err != nil {
			if errors.Is(err, errScryptBusy) {
				badScryptBusy(w)
				return
			}
			w.WriteHeader(500)
			return
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	keys2 := ownerKeys(id)
	var wrapped *string
	if keys2 != nil {
		wrapped = keys2.WrappedKey
	}
	setCookie(w, ownerCookie, newSession(id), ownerMaxAge)
	writeJSON(w, 200, map[string]any{"ok": true, "wrappedKey": wrapped})
}

func handleOwnerView(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	sofreh := getSofreh(id)
	// Legacy sofrehs must log in again once, which sets up their keys.
	if sofreh == nil || sofreh.PubKey == nil || !hasSession(id, readCookie(r, ownerCookie)) {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 401, map[string]string{"error": "وارد نشده‌ای."})
		return
	}
	if rateLimited(r, "owner-view", 120, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	unlocked := nowMs() >= unlockAtMs
	// A corrupt enc/audioEnc value must not 500 the whole owner view.
	safeJSON := func(s *string) any {
		if s == nil || *s == "" {
			return nil
		}
		var v any
		if err := json.Unmarshal([]byte(*s), &v); err != nil {
			return nil
		}
		return v
	}
	type pageOut struct {
		Sofreh Sofreh           `json:"sofreh"`
		Items  []map[string]any `json:"items"`
	}
	pages := sofrehPages(id)
	// The username lives on page 0 only; opening the owner page through a
	// continuation page must not look like the user has no username yet.
	if sofreh.Username == nil {
		for _, p := range pages {
			if p.Username != nil {
				sofreh.Username = p.Username
				break
			}
		}
	}
	byPage := ownerItemsRawChain(pages)
	out := make([]pageOut, 0, len(pages))
	for _, p := range pages {
		if p.Username == nil {
			p.Username = sofreh.Username
		}
		raw := byPage[p.ID]
		items := make([]map[string]any, 0, len(raw))
		for _, it := range raw {
			m := map[string]any{
				"id": it.ID, "kind": it.Kind, "x": it.X, "y": it.Y, "guest": it.Guest,
				"reported": it.Reported, "admin": it.Admin,
				// Attachment name/size stay hidden until unlock, like
				// the letter itself; sealed attachments never expose a
				// plaintext name/size at all (meta decrypts in browser).
				"fileName": nil, "fileSize": nil,
			}
			if unlocked {
				hasEnc := it.Enc != nil && *it.Enc != ""
				m["enc"] = safeJSON(it.Enc)
				m["encAppend"] = safeJSON(it.EncAppend)
				m["audioEnc"] = safeJSON(it.AudioEnc)
				m["videoEnc"] = safeJSON(it.VideoEnc)
				m["fileEnc"] = safeJSON(it.FileEnc)
				if it.FileEnc == nil {
					// legacy plaintext attachment
					m["fileName"] = it.FileName
					m["fileSize"] = it.FileSize
				}
				m["falId"] = it.FalID
				if !hasEnc {
					// legacy plaintext only; sealed items omit the key
					m["message"] = it.Message
					if it.MessageAppend != "" {
						m["messageAppend"] = it.MessageAppend
					}
				}
			}
			// Locked: no message/enc/falId/audioEnc keys at all.
			items = append(items, m)
		}
		out = append(out, pageOut{Sofreh: p, Items: items})
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]any{
		"sofreh": sofreh, "unlockAt": unlockAtMs, "unlocked": unlocked,
		"pages": out, "keys": ownerKeys(id),
	})
}

func handleOwnerLogout(w http.ResponseWriter, r *http.Request) {
	endSession(readCookie(r, ownerCookie))
	w.Header().Set("Cache-Control", "no-store")
	setCookie(w, ownerCookie, "", 0)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

var imageNameRe = regexp.MustCompile(`^[a-f0-9]{32}\.webp$`)

func handleSofrehImage(w http.ResponseWriter, r *http.Request) {
	img := getSofreh(r.PathValue("id"))
	var name string
	if img != nil && img.Image != nil {
		name = *img.Image
	}
	if name == "" || !imageNameRe.MatchString(name) {
		w.WriteHeader(404)
		return
	}
	body, ok := storedBytes("uploads/"+name, filepath.Join(uploadDir(), name))
	if !ok {
		w.WriteHeader(404)
		return
	}
	// ?w=240 is the admin gallery thumbnail: uploads are 900x1200
	// lossless WebP, and 60 of those made the gallery crawl.
	if r.URL.Query().Get("w") == "240" {
		if thumb, ok := sofrehThumb(name, body); ok {
			w.Header().Set("Content-Type", "image/jpeg")
			w.Header().Set("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800")
			writeImage(w, thumb)
			return
		}
	}
	w.Header().Set("Content-Type", "image/webp")
	w.Header().Set("Cache-Control", "public, max-age=86400")
	writeImage(w, body)
}

var fileStoredRe = regexp.MustCompile(`^[a-f0-9]{32}$`)

func handleItemFile(w http.ResponseWriter, r *http.Request) {
	item := getItemFile(r.PathValue("id"))
	if item == nil {
		w.WriteHeader(404)
		return
	}
	// Session before the missing/reported check, so an unauthenticated
	// caller always gets the same 401 for an existing item.
	if !hasGroupSession(item.SofrehID, readCookie(r, ownerCookie)) {
		w.WriteHeader(401)
		return
	}
	if rateLimited(r, "item-dl", 60, 10*60*1000) {
		bad(w, "چند دقیقه صبر کن و دوباره امتحان کن.", 429)
		return
	}
	if item.FileStored == nil || (item.FileName == nil && item.FileEnc == nil) || item.Reported != 0 {
		w.WriteHeader(404)
		return
	}
	// Attachments open with the letters on Yalda night, never before.
	if nowMs() < unlockAtMs {
		w.WriteHeader(404)
		return
	}
	if !fileStoredRe.MatchString(*item.FileStored) {
		w.WriteHeader(404)
		return
	}
	body, ok := storedBytes("files/"+*item.FileStored, filepath.Join(fileDir(), *item.FileStored))
	if !ok {
		w.WriteHeader(404)
		return
	}
	if item.FileEnc != nil {
		// Sealed attachment: ciphertext only; the owner browser
		// decrypts it (name/mime come from the sealed meta).
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", "attachment; filename=file.bin")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(200)
		_, _ = w.Write(body)
		return
	}
	// Legacy plaintext picture: served inline with its sniffed type so
	// the owner can view it; anything else is a forced download.
	ct := http.DetectContentType(body)
	disposition := "attachment"
	if strings.HasPrefix(ct, "image/") {
		disposition = "inline"
	} else {
		ct = "application/octet-stream"
	}
	w.Header().Set("Content-Type", ct)
	// encodeURIComponent leaves ' unescaped, so percent-encode it too.
	w.Header().Set("Content-Disposition",
		disposition+"; filename*=UTF-8''"+strings.ReplaceAll(encodeURIComponent(*item.FileName), "'", "%27"))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(200)
	_, _ = w.Write(body)
}
