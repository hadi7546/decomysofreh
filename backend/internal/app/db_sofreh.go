package app

import (
	"database/sql"
	"encoding/hex"
	"errors"
	"strings"
	"sync"
	"time"
)

type Keys struct {
	KdfSalt    string `json:"kdfSalt"`
	AuthKey    string `json:"authKey"`
	PubKey     string `json:"pubKey"`
	WrappedKey string `json:"wrappedKey"`
}

type Sofreh struct {
	ID            string   `json:"id"`
	Username      *string  `json:"username"`
	Name          string   `json:"name"`
	Design        string   `json:"design"`
	Image         *string  `json:"image"`
	PubKey        *string  `json:"pubKey"`
	HideNames     bool     `json:"hideNames"`
	Public        bool     `json:"public"`
	UsernameShare bool     `json:"usernameShare"`
	Language      string   `json:"language"`
	CatPaid       bool     `json:"catPaid"`
	Cat           bool     `json:"cat"`
	CatPosition   string   `json:"catPosition"`
	CatMovable    bool     `json:"catMovable"`
	CatX          *float64 `json:"catX"`
	CatY          *float64 `json:"catY"`
	Snow          bool     `json:"snow"`
	SnowPaid      bool     `json:"snowPaid"`
	SnowEnabled   bool     `json:"snowEnabled"`
}

// ── Sofreh creation / referral ─────────────────────────────────────

// errCapReached: createSofreh refused because the logical-sofreh cap is
// full (handler maps it to 409 with the FULL string).
var errCapReached = errors.New("sofreh cap reached")

// errHourlyFull: createSofreh refused because the rolling-hour
// creation cap is full (capacity.go).
var errHourlyFull = errors.New("hourly creation cap reached")

// createMu makes the cap re-check + insert atomic against concurrent
// creates (Node gets this from its synchronous section after scrypt).
var createMu sync.Mutex

// The server only ever sees authKey (derived in the browser), never the
// password or the private key. Order per spec §9: cap check, scrypt, then
// a synchronous cap re-check + insert.
func createSofreh(name, design string, image *string, k Keys, referrerID *string, creatorHash, referralCode string, username *string, public bool) (string, error) {
	// An admin referral link with slots left bypasses both caps; the
	// slot itself is claimed atomically in the transaction below.
	if referralRemaining(referralCode) == 0 {
		if gate, _ := checkCreationGate(); gate == gateTotalFull {
			return "", errCapReached
		}
	}
	id := newID()
	salt := newHex(16)
	hash, err := scryptHash(k.AuthKey, salt)
	if err != nil {
		return "", err
	}
	createMu.Lock()
	defer createMu.Unlock()
	// Authoritative caps inside createMu: both counts run in the same
	// transaction as the insert, so concurrent creates can never
	// overshoot the total or the hourly cap.
	tx, err := sqldb.Begin()
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	now := nowMs()
	referralCodeID, claimed := claimReferralCode(tx, referralCode, now)
	var referralCodeArg any
	if claimed {
		referralCodeArg = referralCodeID
	}
	if !claimed {
		if cap := maxSofrehs(); cap > 0 {
			var n int
			err = tx.QueryRow("SELECT (SELECT COUNT(DISTINCT group_id) FROM sofreh WHERE group_id IS NOT NULL) + (SELECT COUNT(*) FROM sofreh WHERE group_id IS NULL)").Scan(&n)
			if err != nil {
				return "", err
			}
			if n >= cap {
				return "", errCapReached
			}
		}
		if hourlyGateIn(tx, hourlyCap(), now, hourlyWindowMs) > 0 {
			return "", errHourlyFull
		}
	}
	_, err = tx.Exec(
		"INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, kdf_salt, pub_key, wrapped_key, group_id, page, referrer_id, creator_hash, referral_code_id, username, is_public) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)",
		id, salt, hex.EncodeToString(hash), name, design, image, now, k.KdfSalt, k.PubKey, k.WrappedKey, id, referrerID, creatorHash, referralCodeArg, username, public)
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		if username != nil && strings.Contains(err.Error(), "UNIQUE") {
			return "", errUsernameTaken
		}
		return "", err
	}
	return id, nil
}

// resolveReferrer: a ?from= value naming an existing sofreh (any page)
// resolves to that chain's logical id; anything else (non-string, empty,
// >64 chars, hidden, unknown) is not a referral. Never an error.
func resolveReferrer(from any) *string {
	s, ok := from.(string)
	if !ok || s == "" || len(s) > 64 || hidden[s] {
		return nil
	}
	var k string
	if err := sqldbRead.QueryRow("SELECT COALESCE(group_id, id) FROM sofreh WHERE id = ?", s).Scan(&k); err != nil {
		return nil
	}
	if hidden[k] {
		return nil
	}
	return &k
}

type ownerKeysRow struct {
	KdfSalt    *string `json:"kdfSalt"`
	WrappedKey *string `json:"wrappedKey"`
}

func ownerKeys(id string) *ownerKeysRow {
	if hidden[id] {
		return nil
	}
	var kdf, wrapped sql.NullString
	err := sqldbRead.QueryRow("SELECT kdf_salt, wrapped_key FROM sofreh WHERE id = ?", id).Scan(&kdf, &wrapped)
	if err != nil {
		return nil
	}
	return &ownerKeysRow{nullStr(kdf), nullStr(wrapped)}
}

func nullStr(ns sql.NullString) *string {
	if ns.Valid {
		return &ns.String
	}
	return nil
}

func nullInt(ni sql.NullInt64) *int64 {
	if ni.Valid {
		return &ni.Int64
	}
	return nil
}

// migrateSofreh seals every plaintext message of the whole group to the new
// key and switches the group to the new keys (mirrors db.ts migrateSofreh).
func migrateSofreh(id string, k Keys) error {
	salt := newHex(16)
	groupID := groupIDOfOn(sqldb, id)
	if groupID == "" {
		groupID = id
	}
	hash, err := scryptHash(k.AuthKey, salt)
	if err != nil {
		return err
	}
	plain := func() ([]struct {
		ID, Message string
	}, error) {
		rows, err := sqldb.Query("SELECT id, message FROM item WHERE sofreh_id IN (SELECT id FROM sofreh WHERE group_id = ? OR id = ?) AND enc IS NULL", groupID, groupID)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		var out []struct {
			ID, Message string
		}
		for rows.Next() {
			var r struct {
				ID, Message string
			}
			if err := rows.Scan(&r.ID, &r.Message); err != nil {
				return nil, err
			}
			out = append(out, r)
		}
		return out, rows.Err()
	}
	var apply func(withKeys bool) error
	apply = func(withKeys bool) error {
		rows, err := plain()
		if err != nil {
			return err
		}
		sealed := make([][2]string, 0, len(rows))
		for _, r := range rows {
			s, err := sealMessage(k.PubKey, r.Message)
			if err != nil {
				return err
			}
			sealed = append(sealed, [2]string{r.ID, s})
		}
		tx, err := sqldb.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()
		if withKeys {
			if _, err := tx.Exec("UPDATE sofreh SET owner_salt = ?, owner_hash = ?, kdf_salt = ?, pub_key = ?, wrapped_key = ? WHERE group_id = ? OR id = ?",
				salt, hex.EncodeToString(hash), k.KdfSalt, k.PubKey, k.WrappedKey, groupID, groupID); err != nil {
				return err
			}
		}
		for _, s := range sealed {
			if _, err := tx.Exec("UPDATE item SET enc = ?, message = '' WHERE id = ? AND enc IS NULL", s[1], s[0]); err != nil {
				return err
			}
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		// a guest may have posted plaintext while we sealed; seal the late ones too
		late, err := plain()
		if err != nil {
			return err
		}
		if len(late) > 0 {
			return apply(false)
		}
		return nil
	}
	if err := apply(true); err != nil {
		return err
	}
	_, _ = sqldb.Exec("PRAGMA wal_checkpoint(TRUNCATE)")
	return nil
}

func scanSofreh(scan func(...any) error) (*Sofreh, error) {
	var s Sofreh
	var image, pub, username sql.NullString
	var hide, share, snowPaid, snowEnabled, catMovable int
	var catX, catY sql.NullFloat64
	var language sql.NullString
	if err := scan(&s.ID, &username, &s.Name, &s.Design, &image, &pub, &hide, &share, &s.Public, &language, &snowPaid, &snowEnabled, &s.CatPaid, &s.Cat, &s.CatPosition, &catMovable, &catX, &catY); err != nil {
		return nil, err
	}
	s.Username = nullStr(username)
	s.Image = nullStr(image)
	s.PubKey = nullStr(pub)
	s.HideNames = hide != 0
	s.UsernameShare = share != 0
	s.SnowPaid = snowPaid != 0
	s.SnowEnabled = snowEnabled != 0
	s.Snow = s.SnowPaid && s.SnowEnabled
	s.CatMovable = catMovable != 0
	if catX.Valid && catY.Valid {
		x, y := catX.Float64, catY.Float64
		s.CatX, s.CatY = &x, &y
	}
	if !validCatPosition(s.CatPosition) {
		s.CatPosition = "top-left"
	}
	s.Language = "fa"
	if language.Valid && language.String == "en" {
		s.Language = "en"
	}
	return &s, nil
}

const sofrehCols = "id, username, name, design, image, pub_key, hide_names, username_share, is_public, language, snow_paid, snow_enabled, cat_paid, cat, cat_position, cat_movable, cat_x, cat_y"

func getSofreh(id string) *Sofreh {
	if hidden[id] {
		return nil
	}
	s, err := scanSofreh(sqldbRead.QueryRow("SELECT "+sofrehCols+" FROM sofreh WHERE id = ? AND deleted_at IS NULL", id).Scan)
	if err != nil {
		return nil
	}
	return s
}

func groupIDOf(id string) string { return groupIDOfOn(sqldbRead, id) }

func groupIDOfOn(db *sql.DB, id string) string {
	var g sql.NullString
	if err := db.QueryRow("SELECT group_id FROM sofreh WHERE id = ?", id).Scan(&g); err != nil {
		return ""
	}
	if g.Valid {
		return g.String
	}
	return ""
}

// sofrehPages: all pages of the logical sofreh this id belongs to, in page
// order (a row whose group_id is still NULL is its own single-page group).
func sofrehPages(id string) []Sofreh { return sofrehPagesOn(sqldbRead, id) }

func sofrehPagesOn(db *sql.DB, id string) []Sofreh {
	groupID := groupIDOfOn(db, id)
	if groupID == "" {
		groupID = id
	}
	rows, err := db.Query("SELECT "+sofrehCols+" FROM sofreh WHERE (group_id = ? OR id = ?) AND deleted_at IS NULL ORDER BY page ASC, created_at ASC", groupID, groupID)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var out []Sofreh
	for rows.Next() {
		s, err := scanSofreh(rows.Scan)
		if err != nil {
			continue
		}
		out = append(out, *s)
	}
	return out
}

// createContinuation: a new physical page for the same logical sofreh;
// copies the owner keys (E2E decryption keeps working) and hide_names;
// referrer_id stays NULL.
func createContinuation(s Sofreh) (string, error) {
	var ownerSalt, ownerHash string
	var kdf, pub, wrapped, group sql.NullString
	var catPaid, cat, catMovable bool
	var catPosition sql.NullString
	var catX, catY sql.NullFloat64
	var hide, snowPaid, snowEnabled int
	var language sql.NullString
	err := sqldb.QueryRow("SELECT owner_salt, owner_hash, kdf_salt, pub_key, wrapped_key, group_id, hide_names, language, snow_paid, snow_enabled, cat_paid, cat, cat_position, cat_movable, cat_x, cat_y FROM sofreh WHERE id = ?", s.ID).
		Scan(&ownerSalt, &ownerHash, &kdf, &pub, &wrapped, &group, &hide, &language, &snowPaid, &snowEnabled, &catPaid, &cat, &catPosition, &catMovable, &catX, &catY)
	if err != nil {
		return "", err
	}
	groupID := s.ID
	if group.Valid {
		groupID = group.String
	}
	var maxPage int
	if err := sqldb.QueryRow("SELECT COALESCE(MAX(page), 0) FROM sofreh WHERE group_id = ? OR id = ?", groupID, groupID).Scan(&maxPage); err != nil {
		return "", err
	}
	id := newID()
	lang := "fa"
	if language.Valid && language.String == "en" {
		lang = "en"
	}
	_, err = sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, kdf_salt, pub_key, wrapped_key, group_id, page, hide_names, language, snow_paid, snow_enabled, cat_paid, cat, cat_position, cat_movable, cat_x, cat_y, is_public) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT is_public FROM sofreh WHERE id=?))",
		id, ownerSalt, ownerHash, s.Name, s.Design, s.Image, nowMs(), nullStr(kdf), nullStr(pub), nullStr(wrapped), groupID, maxPage+1, hide, lang, snowPaid, snowEnabled, catPaid, cat, catPosition.String, catMovable, catX, catY, groupID)
	return id, err
}

// setHideNames: owner toggle, chain-wide so every page reads consistently.
func setHideNames(id string, hide bool) bool {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	v := 0
	if hide {
		v = 1
	}
	_, _ = sqldb.Exec("UPDATE sofreh SET hide_names = ? WHERE group_id = ? OR id = ?", v, groupID, groupID)
	return hide
}

// renameSofreh: owner rename, chain-wide so every page reads the new
// name. A soft-deleted sofreh cannot be renamed.
// setSofrehDesign changes the carpet design (or uploaded photo) of every
// page of the logical sofreh. image is nil for carpet designs.
func setSofrehDesign(id, design string, image *string) bool {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET design = ?, image = ? WHERE (group_id = ? OR id = ?) AND deleted_at IS NULL", design, image, groupID, groupID)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	if n > 0 {
		// Switching between a built-in design and a custom photo
		// changes public-page eligibility.
		bustPublicPageCache()
	}
	return n > 0
}

// sofrehIDByUsername resolves a shared @username link to the first page
// of the sofreh carrying that username, only while the owner keeps
// username sharing on (default on).
func sofrehIDByUsername(username string) string {
	id, _ := sharedSofrehMeta(username)
	return id
}

func sharedSofrehMeta(username string) (string, string) {
	var id, name string
	err := sqldbRead.QueryRow("SELECT id,name FROM sofreh WHERE username=? AND page=0 AND username_share=1 AND deleted_at IS NULL", username).Scan(&id, &name)
	if err != nil || hidden[id] {
		return "", ""
	}
	return id, name
}

func setUsernameShare(id string, on bool) bool {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	v := 0
	if on {
		v = 1
	}
	_, err := sqldb.Exec("UPDATE sofreh SET username_share = ? WHERE group_id = ? OR id = ?", v, groupID, groupID)
	return err == nil
}

// setSofrehLanguage: owner picks the language guests see the sofreh
// in ("fa" or "en"), chain-wide so every page reads consistently.
func setSofrehLanguage(id, language string) bool {
	if language != "fa" && language != "en" {
		return false
	}
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET language = ? WHERE (group_id = ? OR id = ?) AND deleted_at IS NULL", language, groupID, groupID)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n > 0
}

// Snow effect: a paid owner extra. snow_paid is set only by a
// verified Daramet order (kind 'snow'); the owner can then toggle
// snow_enabled chain-wide. Unpaid sofrehs never render snow.
func setSnowEnabled(id string, on bool) bool {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	v := 0
	if on {
		v = 1
	}
	res, err := sqldb.Exec("UPDATE sofreh SET snow_enabled = ? WHERE (group_id = ? OR id = ?) AND snow_paid = 1 AND deleted_at IS NULL", v, groupID, groupID)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	if n > 0 {
		boardCacheBust(groupID)
	}
	return n > 0
}

func grantSnow(id string) {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	if _, err := sqldb.Exec("UPDATE sofreh SET snow_paid = 1, snow_enabled = 1 WHERE group_id = ? OR id = ?", groupID, groupID); err == nil {
		boardCacheBust(groupID)
	}
}

func renameSofreh(id, name string) bool {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET name = ? WHERE (group_id = ? OR id = ?) AND deleted_at IS NULL", name, groupID, groupID)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n > 0
}
func setPublic(id string, on bool) bool {
	group := groupIDOf(id)
	if group == "" {
		group = id
	}
	_, err := sqldb.Exec("UPDATE sofreh SET is_public=? WHERE group_id=? OR id=?", on, group, group)
	if err == nil {
		carpetCache.Lock()
		carpetCache.until = time.Time{}
		carpetCache.Unlock()
		bustPublicPageCache()
	}
	return err == nil
}

type publicSofreh struct {
	ID     string  `json:"id"`
	Name   string  `json:"name"`
	Design string  `json:"design"`
	Image  *string `json:"image"`
	Snow   bool    `json:"snow"`
}

func publicSofrehs() ([]publicSofreh, error) {
	rows, err := sqldbRead.Query(`SELECT s.id,s.name,s.design,s.image,
 s.snow_paid AND s.snow_enabled
 FROM sofreh s WHERE s.is_public=1 AND s.page=0 AND s.deleted_at IS NULL
 ORDER BY s.created_at DESC,s.id LIMIT 5000`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []publicSofreh{}
	for rows.Next() {
		var s publicSofreh
		if err := rows.Scan(&s.ID, &s.Name, &s.Design, &s.Image, &s.Snow); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func setCat(id string, on bool) bool {
	group := groupIDOf(id)
	if group == "" {
		group = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET cat = ? WHERE (group_id = ? OR id = ?) AND cat_paid = 1", on, group, group)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	boardCacheBust(group)
	return n > 0
}

func validCatPosition(p string) bool {
	switch p {
	case "bottom-left", "bottom-right", "middle-left", "middle-right", "top-left", "top-right":
		return true
	}
	return false
}

// setCatSettings stores whether guests may drag the cat and, when the
// owner tapped a spot on the sofreh preview, that exact point (percent
// of the guest viewport). A nil point keeps the saved corner position.
func setCatSettings(id string, movable bool, x, y *float64) bool {
	group := groupIDOf(id)
	if group == "" {
		group = id
	}
	var res sql.Result
	var err error
	if x != nil && y != nil {
		res, err = sqldb.Exec("UPDATE sofreh SET cat_movable = ?, cat_x = ?, cat_y = ? WHERE (group_id = ? OR id = ?) AND cat_paid = 1", movable, *x, *y, group, group)
	} else {
		res, err = sqldb.Exec("UPDATE sofreh SET cat_movable = ? WHERE (group_id = ? OR id = ?) AND cat_paid = 1", movable, group, group)
	}
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	boardCacheBust(group)
	return n > 0
}

func setCatPosition(id, position string) bool {
	group := groupIDOf(id)
	if group == "" {
		group = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET cat_position = ? WHERE (group_id = ? OR id = ?) AND cat_paid = 1", position, group, group)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	boardCacheBust(group)
	return n > 0
}
