package app

import (
	"database/sql"
	"encoding/json"
	"path/filepath"
	"strings"
	"sync"
)

// ── Items ──────────────────────────────────────────────────────────

// placementMu serializes the place/move atomic sections (duplicate
// re-check + page pick + spot + insert; move read + spot + update) that
// Node gets from synchronous execution. Handlers hold it across those
// steps only — never across body reads or scrypt.
var placementMu sync.Mutex

type PublicItem struct {
	ID       string  `json:"id"`
	Kind     string  `json:"kind"`
	X        float64 `json:"x"`
	Y        float64 `json:"y"`
	Guest    string  `json:"guest"`
	FileName *string `json:"fileName,omitempty"`
	FileSize *int64  `json:"fileSize,omitempty"`
	// Admin items get a gold halo on the board; boolean only, no identity.
	Admin bool `json:"admin,omitempty"`
}

type OwnerItem struct {
	PublicItem
	Message  string `json:"message,omitempty"`
	Enc      any    `json:"enc,omitempty"`
	AudioEnc any    `json:"audioEnc,omitempty"`
	FalID    *int64 `json:"falId,omitempty"`
	Reported int    `json:"reported"`
}

// publicItems: guest-facing items of one page, reported excluded. When the
// owner hid names, guest names are blanked in the query itself so they
// never reach the payload; owner/admin reads keep the real names.
func publicItems(sofrehID string, hideNames bool) []PublicItem {
	return publicItemsOn(sqldbRead, sofrehID, hideNames)
}

func publicItemsOn(db *sql.DB, sofrehID string, hideNames bool) []PublicItem {
	guest := "guest"
	if hideNames {
		guest = "''"
	}
	rows, err := db.Query("SELECT id, kind, x, y, "+guest+" AS guest, admin_item FROM item WHERE sofreh_id = ? AND reported = 0 ORDER BY created_at", sofrehID)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := []PublicItem{}
	for rows.Next() {
		var it PublicItem
		var admin int
		if err := rows.Scan(&it.ID, &it.Kind, &it.X, &it.Y, &it.Guest, &admin); err != nil {
			continue
		}
		it.Admin = admin != 0
		out = append(out, it)
	}
	return out
}

type ownerItemRaw struct {
	PublicItem
	Message       string
	MessageAppend string
	Enc           *string
	EncAppend     *string
	AudioEnc      *string
	VideoEnc      *string
	FileEnc       *string
	FalID         *int64
	Reported      int
}

// ownerItemsRawChain returns items by page (reported included, real names),
// with the raw enc/audio_enc JSON strings for the handler to safe-parse
// (and to withhold entirely while locked).
func ownerItemsRawChain(pages []Sofreh) map[string][]ownerItemRaw {
	if len(pages) == 0 {
		return nil
	}
	ids := make([]any, len(pages))
	for i, page := range pages {
		ids[i] = page.ID
	}
	params := strings.Repeat(",?", len(ids)-1)
	rows, err := sqldbRead.Query("SELECT sofreh_id, id, kind, x, y, guest, message, enc, fal_id, reported, file_name, file_size, video_enc, audio_enc, admin_item, file_enc, enc_append, message_append FROM item WHERE sofreh_id IN (?"+params+") ORDER BY sofreh_id, created_at", ids...)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := make(map[string][]ownerItemRaw, len(pages))
	for rows.Next() {
		var pageID string
		var it ownerItemRaw
		var enc, fn, videoEnc, audioEnc, fileEnc, encAppend, msgAppend sql.NullString
		var fal, fs sql.NullInt64
		var admin int
		if err := rows.Scan(&pageID, &it.ID, &it.Kind, &it.X, &it.Y, &it.Guest, &it.Message, &enc, &fal, &it.Reported, &fn, &fs, &videoEnc, &audioEnc, &admin, &fileEnc, &encAppend, &msgAppend); err != nil {
			continue
		}
		it.Enc = nullStr(enc)
		it.EncAppend = nullStr(encAppend)
		it.MessageAppend = msgAppend.String
		it.AudioEnc = nullStr(audioEnc)
		it.VideoEnc = nullStr(videoEnc)
		it.FileEnc = nullStr(fileEnc)
		it.FalID = nullInt(fal)
		it.FileName = nullStr(fn)
		it.FileSize = nullInt(fs)
		it.Admin = admin != 0
		out[pageID] = append(out[pageID], it)
	}
	return out
}

type itemFile struct {
	SofrehID   string
	FileName   *string
	FileStored *string
	FileSize   *int64
	FileEnc    *string
	Reported   int
}

// getItemFile: metadata for the owner-only download route; never expose
// file_stored to the client.
func getItemFile(id string) *itemFile {
	var f itemFile
	var fn, fs, fe sql.NullString
	var size sql.NullInt64
	err := sqldbRead.QueryRow("SELECT sofreh_id, file_name, file_stored, file_size, reported, file_enc FROM item WHERE id = ?", id).
		Scan(&f.SofrehID, &fn, &fs, &size, &f.Reported, &fe)
	if err != nil {
		return nil
	}
	f.FileName = nullStr(fn)
	f.FileStored = nullStr(fs)
	f.FileSize = nullInt(size)
	f.FileEnc = nullStr(fe)
	return &f
}

type itemMedia struct {
	SofrehID string
	Stored   *string
	Enc      *string
	Reported int
}

// getItemMedia: metadata for the owner-only sealed media download route;
// never expose audio_stored to the client.
func getItemMedia(id string, video bool) *itemMedia {
	var a itemMedia
	var stored, enc sql.NullString
	query := "SELECT sofreh_id, audio_stored, audio_enc, reported FROM item WHERE id = ?"
	if video {
		query = "SELECT sofreh_id, video_stored, video_enc, reported FROM item WHERE id = ?"
	}
	err := sqldbRead.QueryRow(query, id).
		Scan(&a.SofrehID, &stored, &enc, &a.Reported)
	if err != nil {
		return nil
	}
	a.Stored = nullStr(stored)
	a.Enc = nullStr(enc)
	return &a
}

type moveItemRow struct {
	SofrehID      string
	GuestHash     *string
	CreatedAt     int64
	MoveStartedAt *int64
}

// getItemForMove: the fields the move route gates on (existence, owner
// guest_hash, placement time, and when the guest pressed move). Reported
// items can still be moved, so reported is not selected.
func getItemForMove(id string) *moveItemRow {
	var m moveItemRow
	var gh sql.NullString
	var started sql.NullInt64
	err := sqldb.QueryRow("SELECT sofreh_id, guest_hash, created_at, move_started_at FROM item WHERE id = ?", id).
		Scan(&m.SofrehID, &gh, &m.CreatedAt, &started)
	if err != nil {
		return nil
	}
	m.GuestHash = nullStr(gh)
	if started.Valid {
		m.MoveStartedAt = &started.Int64
	}
	return &m
}

// startMoveWindow stamps the first press of «جابه‌جاش کن»; later presses
// keep the original stamp, so the 60s window never extends. Caller holds
// placementMu.
func startMoveWindow(id string, at int64) error {
	_, err := sqldb.Exec("UPDATE item SET move_started_at = ? WHERE id = ? AND move_started_at IS NULL", at, id)
	return err
}

// moveItem updates position only; the move window runs from the first
// press of the move button and never extends.
func moveItem(id string, x, y float64) error {
	_, err := sqldb.Exec("UPDATE item SET x = ?, y = ? WHERE id = ?", x, y, id)
	return err
}

// deleteOwnItem removes one item only when the caller's guest hash
// owns it. It returns the item's page id and the stored objects
// (attachment, voice note) nothing else references, for the caller to
// erase after the row is gone. found=false means no such item;
// owned=false means it belongs to another guest. Caller holds
// placementMu so placement cannot race the delete.
func itemSofrehID(id string) (string, bool) {
	var sofrehID string
	if err := sqldb.QueryRow("SELECT sofreh_id FROM item WHERE id = ?", id).Scan(&sofrehID); err != nil {
		return "", false
	}
	return sofrehID, true
}

func deleteOwnItem(id, guestHash string) (sofrehID string, objects []storedObject, found, owned bool) {
	var gh, file, video, audio sql.NullString
	err := sqldb.QueryRow("SELECT sofreh_id, guest_hash, file_stored, video_stored, audio_stored FROM item WHERE id = ?", id).
		Scan(&sofrehID, &gh, &file, &video, &audio)
	if err != nil {
		return "", nil, false, false
	}
	if !gh.Valid || gh.String != guestHash {
		return sofrehID, nil, true, false
	}
	res, err := sqldb.Exec("DELETE FROM item WHERE id = ? AND guest_hash = ?", id, guestHash)
	if err != nil {
		return sofrehID, nil, true, false
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sofrehID, nil, true, false
	}
	return sofrehID, unreferencedItemObjects(file, video, audio), true, true
}

// deleteItemAsOwner removes any item on the owner's sofreh (the caller
// has already checked the owner session against the item's sofreh
// group). Same erasure reporting as deleteOwnItem. Caller holds
// placementMu.
func deleteItemAsOwner(id string) (sofrehID string, objects []storedObject, found bool) {
	var file, video, audio sql.NullString
	err := sqldb.QueryRow("SELECT sofreh_id, file_stored, video_stored, audio_stored FROM item WHERE id = ?", id).
		Scan(&sofrehID, &file, &video, &audio)
	if err != nil {
		return "", nil, false
	}
	res, err := sqldb.Exec("DELETE FROM item WHERE id = ?", id)
	if err != nil {
		return sofrehID, nil, false
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sofrehID, nil, false
	}
	return sofrehID, unreferencedItemObjects(file, video, audio), true
}

func unreferencedItemObjects(file, video, audio sql.NullString) (objects []storedObject) {
	if file.Valid && fileStoredRe.MatchString(file.String) {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE file_stored = ?", file.String).Scan(&n) == nil && n == 0 {
			objects = append(objects, storedObject{"files/" + file.String, filepath.Join(fileDir(), file.String)})
		}
	}
	if audio.Valid && fileStoredRe.MatchString(audio.String) {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE audio_stored = ?", audio.String).Scan(&n) == nil && n == 0 {
			objects = append(objects, storedObject{"audio/" + audio.String, filepath.Join(audioDir(), audio.String)})
		}
	}
	if video.Valid && fileStoredRe.MatchString(video.String) {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE video_stored = ?", video.String).Scan(&n) == nil && n == 0 {
			objects = append(objects, storedObject{"video/" + video.String, filepath.Join(videoDir(), video.String)})
		}
	}
	return objects
}

// editOwnLetter replaces the guest name and sealed letter of the
// caller's own item only. enc set => message stored empty, exactly
// like placement; legacy plaintext sofrehs keep plaintext message.
// Caller holds placementMu.
func editOwnLetter(id, guestHash, guest, message string, enc *string) (sofrehID string, found, owned bool) {
	var gh sql.NullString
	err := sqldb.QueryRow("SELECT sofreh_id, guest_hash FROM item WHERE id = ?", id).Scan(&sofrehID, &gh)
	if err != nil {
		return "", false, false
	}
	if !gh.Valid || gh.String != guestHash {
		return sofrehID, true, false
	}
	res, err := sqldb.Exec("UPDATE item SET guest = ?, message = ?, enc = ? WHERE id = ? AND guest_hash = ?", guest, message, enc, id, guestHash)
	if err != nil {
		return sofrehID, true, false
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sofrehID, true, false
	}
	return sofrehID, true, true
}

// editOwnItemInput is one guest edit: letter replace/append/keep plus
// voice-note and picture keep/delete/replace. New media bytes are
// already stored by the handler under random names; this only swaps
// the row pointers and reports the old objects for erasure.
type editOwnItemInput struct {
	Guest       string
	LetterMode  string // "replace" | "append" | "keep"
	Message     string
	Enc         *string
	AudioAction string // "keep" | "delete" | "replace"
	AudioStored *string
	AudioEnc    *string
	VideoAction string // "keep" | "delete" | "replace"
	VideoStored *string
	VideoEnc    *string
	FileAction  string // "keep" | "delete" | "replace"
	FileStored  *string
	FileSize    *int64
	FileEnc     *string
}

func editOwnItem(id, guestHash string, in editOwnItemInput) (sofrehID string, old []storedObject, hasVideo, hasAudio, hasFile, found, owned bool) {
	var gh, file, video, audio, encAppend, msgAppend sql.NullString
	err := sqldb.QueryRow("SELECT sofreh_id, guest_hash, file_stored, video_stored, audio_stored, enc_append, message_append FROM item WHERE id = ?", id).
		Scan(&sofrehID, &gh, &file, &video, &audio, &encAppend, &msgAppend)
	if err != nil {
		return "", nil, false, false, false, false, false
	}
	if !gh.Valid || gh.String != guestHash {
		return sofrehID, nil, false, false, false, true, false
	}
	sets := []string{"guest = ?"}
	args := []any{in.Guest}
	switch in.LetterMode {
	case "replace":
		sets = append(sets, "message = ?", "enc = ?")
		args = append(args, in.Message, in.Enc)
	case "append":
		if in.Enc != nil {
			// Appended chunks stay sealed one by one; the owner joins
			// them after the main letter. Capped so appends cannot
			// grow the row without bound.
			var chunks []json.RawMessage
			if encAppend.Valid && encAppend.String != "" {
				_ = json.Unmarshal([]byte(encAppend.String), &chunks)
			}
			if len(chunks) >= 20 {
				return sofrehID, nil, false, false, false, true, false
			}
			chunks = append(chunks, json.RawMessage(*in.Enc))
			joined, _ := json.Marshal(chunks)
			sets = append(sets, "enc_append = ?")
			args = append(args, string(joined))
		} else {
			joined := in.Message
			if msgAppend.Valid && msgAppend.String != "" {
				joined = msgAppend.String + "\n\n" + in.Message
			}
			if len([]rune(joined)) > 20000 {
				return sofrehID, nil, false, false, false, true, false
			}
			sets = append(sets, "message_append = ?")
			args = append(args, joined)
		}
	}
	hasAudio = audio.Valid
	switch in.AudioAction {
	case "delete":
		sets = append(sets, "audio_stored = NULL", "audio_enc = NULL")
		hasAudio = false
	case "replace":
		sets = append(sets, "audio_stored = ?", "audio_enc = ?")
		args = append(args, in.AudioStored, in.AudioEnc)
		hasAudio = true
	}
	hasVideo = video.Valid
	switch in.VideoAction {
	case "delete":
		sets = append(sets, "video_stored = NULL", "video_enc = NULL")
		hasVideo = false
	case "replace":
		sets = append(sets, "video_stored = ?", "video_enc = ?")
		args = append(args, in.VideoStored, in.VideoEnc)
		hasVideo = true
	}
	hasFile = file.Valid
	switch in.FileAction {
	case "delete":
		sets = append(sets, "file_stored = NULL", "file_enc = NULL", "file_name = NULL", "file_size = NULL", "file_type = NULL")
		hasFile = false
	case "replace":
		sets = append(sets, "file_stored = ?", "file_enc = ?", "file_name = NULL", "file_size = ?", "file_type = NULL")
		args = append(args, in.FileStored, in.FileEnc, in.FileSize)
		hasFile = true
	}
	args = append(args, id, guestHash)
	res, err := sqldb.Exec("UPDATE item SET "+strings.Join(sets, ", ")+" WHERE id = ? AND guest_hash = ?", args...)
	if err != nil {
		return sofrehID, nil, false, false, false, true, false
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sofrehID, nil, false, false, false, true, false
	}
	// Old media nothing else references is erased by the caller.
	if in.FileAction != "keep" && file.Valid && fileStoredRe.MatchString(file.String) {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE file_stored = ?", file.String).Scan(&n) == nil && n == 0 {
			old = append(old, storedObject{"files/" + file.String, filepath.Join(fileDir(), file.String)})
		}
	}
	if in.AudioAction != "keep" && audio.Valid && fileStoredRe.MatchString(audio.String) {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE audio_stored = ?", audio.String).Scan(&n) == nil && n == 0 {
			old = append(old, storedObject{"audio/" + audio.String, filepath.Join(audioDir(), audio.String)})
		}
	}
	if (in.VideoAction == "replace" || in.VideoAction == "delete") && video.Valid && fileStoredRe.MatchString(video.String) {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE video_stored = ?", video.String).Scan(&n) == nil && n == 0 {
			old = append(old, storedObject{"video/" + video.String, filepath.Join(videoDir(), video.String)})
		}
	}
	return sofrehID, old, hasVideo, hasAudio, hasFile, true, true
}

func countItems(sofrehID string) int {
	var n int
	if err := sqldb.QueryRow("SELECT COUNT(*) FROM item WHERE sofreh_id = ?", sofrehID).Scan(&n); err != nil {
		return 0
	}
	return n
}

// countChainItems: gifts across every page of the logical sofreh,
// reported excluded (the total the guest page shows).
func countChainItems(id string) int {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	var n int
	err := sqldbRead.QueryRow("SELECT COUNT(*) FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE i.reported = 0 AND (s.group_id = ? OR s.id = ?)", groupID, groupID).Scan(&n)
	if err != nil {
		return 0
	}
	return n
}

type addItemInput struct {
	SofrehID    string
	Kind        string
	X, Y        float64
	Guest       string
	Message     string
	Enc         *string
	FalID       *int64
	GuestHash   string
	FileName    *string
	FileStored  *string
	FileSize    *int64
	FileType    *string
	AudioStored *string
	AudioEnc    *string
	VideoStored *string
	VideoEnc    *string
	FileEnc     *string
	Admin       bool
}

// addItem: enc set => message is ” and only the sealed ciphertext is
// stored; file/audio bytes live on disk under their random-hex names.
func addItem(i addItemInput) (string, error) {
	id := newID()
	adminItem := 0
	if i.Admin {
		adminItem = 1
	}
	_, err := sqldb.Exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, enc, fal_id, guest_hash, file_name, file_stored, file_size, file_type, audio_stored, audio_enc, video_stored, video_enc, admin_item, created_at, file_enc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		id, i.SofrehID, i.Kind, i.X, i.Y, i.Guest, i.Message, i.Enc, i.FalID, i.GuestHash,
		i.FileName, i.FileStored, i.FileSize, i.FileType, i.AudioStored, i.AudioEnc, i.VideoStored, i.VideoEnc, adminItem, nowMs(), i.FileEnc)
	return id, err
}

// guestItemInChain: this guest already placed on ANY page of the group
// (reported included). Admin placements do not count: they never block
// a later regular placement from the same browser.
func guestItemInChain(groupID, guestHash string) bool {
	return guestItemInChainOn(sqldbRead, groupID, guestHash)
}

func guestItemInChainOn(db *sql.DB, groupID, guestHash string) bool {
	var id string
	err := db.QueryRow("SELECT i.id FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE (s.group_id = ? OR s.id = ?) AND i.guest_hash = ? AND i.admin_item = 0 LIMIT 1", groupID, groupID, guestHash).Scan(&id)
	return err == nil
}
