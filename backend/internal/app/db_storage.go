package app

import (
	"database/sql"
	"os"
	"sync"
	"time"
)

// ── Storage stats ──────────────────────────────────────────────────

type DirStats struct {
	Count int64 `json:"count"`
	Bytes int64 `json:"bytes"`
}

type StorageStats struct {
	Photos DirStats `json:"photos"`
	Audio  DirStats `json:"audio"`
	Files  DirStats `json:"files"`
	Source string   `json:"source"` // "s3" | "local"
}

// s3ListPrefix is the hook for the S3 agent (s3.go): list one prefix
// ("uploads/", "audio/", "files/") and return its count+bytes, ok=false
// on any failure/disabled. When nil or any prefix fails, storageStats
// falls back to scanning the local dirs, like db.ts.
var s3ListPrefix func(prefix string) (DirStats, bool)

func dirStats(dir string) DirStats {
	var st DirStats
	entries, err := os.ReadDir(dir)
	if err != nil {
		return st
	}
	for _, e := range entries {
		if info, err := e.Info(); err == nil && info.Mode().IsRegular() {
			st.Count++
			st.Bytes += info.Size()
		}
	}
	return st
}

// fetchStorageStats returns the stats plus whether they are
// authoritative: an S3 total, or a local scan when S3 is disabled.
// When S3 is configured but a listing fails, the local scan comes
// back as a placeholder with ok=false so callers keep the previous
// S3 numbers instead of replacing them with the small local subset.
func fetchStorageStats() (StorageStats, bool) {
	if s3ListPrefix != nil && s3Enabled() {
		// The three prefix listings are independent network calls;
		// running them in sequence tripled the wait on a cold cache.
		var photos, audio, files DirStats
		var ok1, ok2, ok3 bool
		var wg sync.WaitGroup
		wg.Add(3)
		go func() { defer wg.Done(); photos, ok1 = s3ListPrefix("uploads/") }()
		go func() { defer wg.Done(); audio, ok2 = s3ListPrefix("audio/") }()
		go func() { defer wg.Done(); files, ok3 = s3ListPrefix("files/") }()
		wg.Wait()
		if ok1 && ok2 && ok3 {
			return StorageStats{Photos: photos, Audio: audio, Files: files, Source: "s3"}, true
		}
		return localStorageStats(), false
	}
	return localStorageStats(), true
}

func localStorageStats() StorageStats {
	return StorageStats{
		Photos: dirStats(uploadDir()),
		Audio:  dirStats(audioDir()),
		Files:  dirStats(fileDir()),
		Source: "local",
	}
}

var (
	storageMu       sync.Mutex
	storageCache    *StorageStats
	storageCacheAt  int64
	storageRetryAt  int64
	storageInflight bool
)

// swrCache is a tiny stale-while-revalidate cache for admin aggregates:
// the first call computes, later calls return instantly and refresh in
// the background once the value is older than the TTL. Dashboard numbers
// a few seconds old are fine; a 1.6s wait on every click is not.
type swrCache[T any] struct {
	mu       sync.Mutex
	value    *T
	at       int64
	inflight bool
}

func (c *swrCache[T]) get(ttlMs int64, fetch func() T) T {
	c.mu.Lock()
	if c.value != nil {
		v := *c.value
		if nowMs()-c.at >= ttlMs && !c.inflight {
			c.inflight = true
			go func() {
				fresh := fetch()
				c.mu.Lock()
				c.value = &fresh
				c.at = nowMs()
				c.inflight = false
				c.mu.Unlock()
			}()
		}
		c.mu.Unlock()
		return v
	}
	// Only the first caller should run a cold query. This lock belongs
	// to one cache entry, so unrelated reports can still run concurrently.
	defer c.mu.Unlock()
	v := fetch()
	c.value = &v
	c.at = nowMs()
	return v
}

// prime stores a freshly computed value (used by the background
// dashboard refresh, which computes guest counts directly instead
// of accepting a stale SWR value into a fresh snapshot).
func (c *swrCache[T]) prime(v T) {
	c.mu.Lock()
	c.value = &v
	c.at = nowMs()
	c.mu.Unlock()
}

// peekOrPrime never blocks: a cold cache returns the zero value and
// primes in the background. Request paths use it so a deploy cannot
// make the first admin load pay a distinct scan; the background
// dashboard refresh uses get() and stores the real numbers.
func (c *swrCache[T]) peekOrPrime(ttlMs int64, fetch func() T) T {
	c.mu.Lock()
	if c.value != nil {
		v := *c.value
		stale := nowMs()-c.at >= ttlMs
		if stale && !c.inflight {
			c.inflight = true
			go func() {
				fresh := fetch()
				c.mu.Lock()
				c.value = &fresh
				c.at = nowMs()
				c.inflight = false
				c.mu.Unlock()
			}()
		}
		c.mu.Unlock()
		return v
	}
	if !c.inflight {
		c.inflight = true
		go func() {
			fresh := fetch()
			c.mu.Lock()
			c.value = &fresh
			c.at = nowMs()
			c.inflight = false
			c.mu.Unlock()
		}()
	}
	c.mu.Unlock()
	var zero T
	return zero
}

// warmStorageStats fills the storage cache in the background at startup
// so the first dashboard load after a deploy never waits on an S3 listing.
func warmStorageStats() { go storageStats() }

// storageStats: 5min cache, stale-while-revalidate. Callers never
// block on a listing: Parspack lists at roughly 8ms per object, so a
// full refresh takes tens of seconds in the background. Until the
// first refresh lands, the local scan is served as a placeholder.
func storageStats() StorageStats {
	storageMu.Lock()
	if storageCache == nil {
		refreshStorageStatsLocked()
		storageMu.Unlock()
		return localStorageStats()
	}
	stats := *storageCache
	if nowMs()-storageCacheAt >= 300_000 {
		refreshStorageStatsLocked()
	}
	storageMu.Unlock()
	return stats
}

// refreshStorageStatsLocked starts one background refresh unless one
// is already running or the last failure is still in its backoff.
// Caller holds storageMu.
func refreshStorageStatsLocked() {
	if storageInflight || nowMs() < storageRetryAt {
		return
	}
	storageInflight = true
	go func() {
		stats, ok := fetchStorageStats()
		storageMu.Lock()
		storageInflight = false
		if ok {
			storageCache = &stats
			storageCacheAt = nowMs()
			storageRetryAt = 0
		} else {
			// Keep the previous S3 numbers; retry in 30s.
			storageRetryAt = nowMs() + 30_000
		}
		storageMu.Unlock()
	}()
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
