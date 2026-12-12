package app

import (
	"strconv"
	"sync"
)

// In-process 2s memo for the live board body (board-cache.ts, GET
// /api/sofreh/{id}/items). Keyed by requested id + hide-names state;
// placement and move bust every entry whose chain contains the touched
// page, so the placer (and anyone polling that chain) sees fresh data
// immediately.
const (
	boardCacheTTLms = 2_000
	boardCacheMax   = 500
)

type boardCacheEntry struct {
	body    []byte
	etag    string
	pageIDs []string
	expires int64
}

var (
	boardMu    sync.Mutex
	boardCache = map[string]*boardCacheEntry{}
	boardOrder []string // insertion order, for oldest-first eviction
)

// boardCacheKey: "<requestedId>|<hideNames?1:0>".
func boardCacheKey(id string, hideNames bool) string {
	hide := 0
	if hideNames {
		hide = 1
	}
	return id + "|" + strconv.Itoa(hide)
}

func boardCacheGet(key string) (body []byte, etag string, ok bool) {
	boardMu.Lock()
	defer boardMu.Unlock()
	hit, found := boardCache[key]
	if !found {
		return nil, "", false
	}
	if hit.expires <= nowMs() {
		boardCacheDeleteLocked(key)
		return nil, "", false
	}
	return hit.body, hit.etag, true
}

func boardCacheSet(key string, body []byte, etag string, pageIDs []string) {
	boardMu.Lock()
	defer boardMu.Unlock()
	if len(boardCache) >= boardCacheMax {
		// drop expired first, then oldest; entries live 2s so this stays tiny
		now := nowMs()
		for k, v := range boardCache {
			if v.expires <= now {
				boardCacheDeleteLocked(k)
			}
		}
		for len(boardCache) >= boardCacheMax && len(boardOrder) > 0 {
			boardCacheDeleteLocked(boardOrder[0])
		}
	}
	if _, exists := boardCache[key]; !exists {
		boardOrder = append(boardOrder, key)
	}
	boardCache[key] = &boardCacheEntry{
		body:    body,
		etag:    etag,
		pageIDs: pageIDs,
		expires: nowMs() + boardCacheTTLms,
	}
}

// boardCacheBust deletes every entry whose chain contains pageID.
func boardCacheBust(pageID string) {
	boardMu.Lock()
	defer boardMu.Unlock()
	for k, v := range boardCache {
		for _, id := range v.pageIDs {
			if id == pageID {
				boardCacheDeleteLocked(k)
				break
			}
		}
	}
}

// Caller holds boardMu.
func boardCacheDeleteLocked(key string) {
	if _, ok := boardCache[key]; !ok {
		return
	}
	delete(boardCache, key)
	for i, k := range boardOrder {
		if k == key {
			boardOrder = append(boardOrder[:i], boardOrder[i+1:]...)
			break
		}
	}
}
