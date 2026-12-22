package app

import (
	"encoding/hex"
	"errors"
	"net/http"
)

// Change password for a logged-in owner, without the current password:
// the owner session alone authorizes it. The browser re-wraps the same
// private key under a key derived from the new password and sends only
// the new salt, the new authKey and the new wrapped key; the password
// itself never reaches the server, and letters keep decrypting because
// the keypair does not change. The current session stays valid (the
// owner is not signed out); every other session of the group ends.
func handleOwnerPassword(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	token := readCookie(r, ownerCookie)
	if getSofreh(id) == nil || !hasGroupSession(id, token) {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 401, map[string]string{"error": "وارد نشده‌ای."})
		return
	}
	if rateLimited(r, "owner-password", 10, 10*60*1000) {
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
	k := Keys{
		KdfSalt:    strVal(b["kdfSalt"]),
		AuthKey:    strVal(b["authKey"]),
		WrappedKey: strVal(b["wrappedKey"]),
	}
	if !isObj || !isSalt(k.KdfSalt) || !isAuthKey(k.AuthKey) || !isWrapped(k.WrappedKey) {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	// Legacy sofreh without keys: it must log in once with its password
	// first, which sets the keypair up; there is nothing to re-wrap yet.
	keys := ownerKeys(id)
	if keys == nil || keys.KdfSalt == nil || keys.WrappedKey == nil {
		bad(w, "اول یه بار با رمزت وارد سفره شو، بعد رمز رو عوض کن.", 409)
		return
	}
	if err := changeOwnerPassword(id, token, k); err != nil {
		if errors.Is(err, errScryptBusy) {
			badScryptBusy(w)
			return
		}
		w.WriteHeader(500)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// changeOwnerPassword atomically switches the whole group to the new
// salt/auth hash/wrapped key and ends every session except keepToken.
func changeOwnerPassword(id, keepToken string, k Keys) error {
	salt := newHex(16)
	groupID := groupIDOfOn(sqldb, id)
	if groupID == "" {
		groupID = id
	}
	hash, err := scryptHash(k.AuthKey, salt)
	if err != nil {
		return err
	}
	tx, err := sqldb.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec("UPDATE sofreh SET owner_salt = ?, owner_hash = ?, kdf_salt = ?, wrapped_key = ? WHERE group_id = ? OR id = ?",
		salt, hex.EncodeToString(hash), k.KdfSalt, k.WrappedKey, groupID, groupID); err != nil {
		return err
	}
	if _, err := tx.Exec("DELETE FROM session WHERE token_hash != ? AND sofreh_id IN (SELECT id FROM sofreh WHERE group_id = ? OR id = ?)",
		hashToken(keepToken), groupID, groupID); err != nil {
		return err
	}
	return tx.Commit()
}
