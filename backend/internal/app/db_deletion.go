package app

import (
	"database/sql"
	"path/filepath"
	"strings"
)

// deleteGraceMs: a deleted sofreh stays restorable for one day,
// then purgeExpiredDeleted erases it for good.
const deleteGraceMs = 24 * 60 * 60 * 1000

// deletedAtOf: when this sofreh was soft-deleted (0 = not deleted /
// unknown). Any page id of the group answers for the whole group.
func deletedAtOf(id string) int64 {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	var at sql.NullInt64
	_ = sqldbRead.QueryRow("SELECT MAX(deleted_at) FROM sofreh WHERE group_id = ? OR id = ?", groupID, groupID).Scan(&at)
	if at.Valid {
		return at.Int64
	}
	return 0
}

// softDeleteSofrehGroup hides the whole logical sofreh and ends its
// owner sessions; rows and files stay for the grace day so the owner
// can restore. Caller holds placementMu.
func softDeleteSofrehGroup(id string, now int64) bool {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET deleted_at = ? WHERE (group_id = ? OR id = ?) AND deleted_at IS NULL", now, groupID, groupID)
	if err != nil {
		return false
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return false
	}
	_, _ = sqldb.Exec("DELETE FROM session WHERE sofreh_id IN (SELECT id FROM sofreh WHERE group_id = ? OR id = ?)", groupID, groupID)
	return true
}

// restoreSofrehGroup brings a soft-deleted sofreh back, inside grace.
func restoreSofrehGroup(id string) bool {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET deleted_at = NULL WHERE group_id = ? OR id = ?", groupID, groupID)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n > 0
}

// purgeExpiredDeleted hard-deletes every sofreh whose grace day has
// passed, erasing its stored objects too. Returns how many logical
// sofrehs were purged.
func purgeExpiredDeleted(now int64) int {
	rows, err := sqldbRead.Query("SELECT id FROM sofreh WHERE deleted_at IS NOT NULL AND deleted_at <= ? AND page = 0", now-deleteGraceMs)
	if err != nil {
		return 0
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	purged := 0
	for _, id := range ids {
		placementMu.Lock()
		objects, ok := deleteSofrehGroup(id)
		placementMu.Unlock()
		if !ok {
			continue
		}
		eraseStoredObjects(objects)
		purged++
	}
	return purged
}

type storedObject struct {
	Key   string // S3 key, e.g. audio/<32hex>
	Local string // local disk path
}

// deleteSofrehGroup removes a whole logical sofreh: every page, its
// items and owner sessions, in one transaction. Support messages and
// child sofrehs keep existing, just unlinked. It returns the stored
// objects (photo, attachments, voice notes) that no remaining row
// references, so the caller can erase them from disk and S3 after the
// commit. Caller holds placementMu so no guest placement can race it.
func deleteSofrehGroup(id string) ([]storedObject, bool) {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	rows, err := sqldb.Query("SELECT id, image FROM sofreh WHERE group_id = ? OR id = ?", groupID, groupID)
	if err != nil {
		return nil, false
	}
	var pageIDs []string
	images := map[string]bool{}
	for rows.Next() {
		var pid string
		var image sql.NullString
		if err := rows.Scan(&pid, &image); err != nil {
			rows.Close()
			return nil, false
		}
		pageIDs = append(pageIDs, pid)
		if image.Valid && imageNameRe.MatchString(image.String) {
			images[image.String] = true
		}
	}
	rows.Close()
	if len(pageIDs) == 0 {
		return nil, false
	}
	marks := strings.TrimSuffix(strings.Repeat("?,", len(pageIDs)), ",")
	args := make([]any, len(pageIDs))
	for i, pid := range pageIDs {
		args[i] = pid
	}
	files := map[string]bool{}
	audios := map[string]bool{}
	videos := map[string]bool{}
	rows, err = sqldb.Query("SELECT file_stored, video_stored, audio_stored FROM item WHERE sofreh_id IN ("+marks+")", args...)
	if err != nil {
		return nil, false
	}
	for rows.Next() {
		var file, video, audio sql.NullString
		if err := rows.Scan(&file, &video, &audio); err != nil {
			rows.Close()
			return nil, false
		}
		if file.Valid && fileStoredRe.MatchString(file.String) {
			files[file.String] = true
		}
		if audio.Valid && fileStoredRe.MatchString(audio.String) {
			audios[audio.String] = true
		}
		if video.Valid && fileStoredRe.MatchString(video.String) {
			videos[video.String] = true
		}
	}
	rows.Close()

	tx, err := sqldb.Begin()
	if err != nil {
		return nil, false
	}
	defer tx.Rollback()
	for _, q := range []string{
		"UPDATE contact SET sofreh_id = NULL WHERE sofreh_id IN (" + marks + ")",
		"UPDATE sofreh SET referrer_id = NULL WHERE referrer_id IN (" + marks + ")",
		"DELETE FROM session WHERE sofreh_id IN (" + marks + ")",
		"DELETE FROM item WHERE sofreh_id IN (" + marks + ")",
		"DELETE FROM sofreh WHERE id IN (" + marks + ")",
	} {
		if _, err := tx.Exec(q, args...); err != nil {
			return nil, false
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, false
	}

	boardCacheBust(groupID)
	// Only erase objects nothing else references any more.
	var objects []storedObject
	for name := range images {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM sofreh WHERE image = ?", name).Scan(&n) == nil && n == 0 {
			objects = append(objects, storedObject{"uploads/" + name, filepath.Join(uploadDir(), name)})
		}
	}
	for name := range files {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE file_stored = ?", name).Scan(&n) == nil && n == 0 {
			objects = append(objects, storedObject{"files/" + name, filepath.Join(fileDir(), name)})
		}
	}
	for name := range audios {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE audio_stored = ?", name).Scan(&n) == nil && n == 0 {
			objects = append(objects, storedObject{"audio/" + name, filepath.Join(audioDir(), name)})
		}
	}
	for name := range videos {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE video_stored = ?", name).Scan(&n) == nil && n == 0 {
			objects = append(objects, storedObject{"video/" + name, filepath.Join(videoDir(), name)})
		}
	}
	return objects, true
}
