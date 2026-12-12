// In-process memo for the live board refresh body (GET
// /api/sofreh/[id]/items) and the guest page's pages+items data. Guests
// poll every 5s while placing; without this, every poll rebuilt every
// page, stringified, and hashed on the one request thread. Placement and
// move bust every entry whose chain contains the touched page, so the
// placer (and anyone polling that chain) sees fresh data immediately;
// the TTL only bounds staleness for changes that bypass those routes
// (none in normal flow: hide-names busts too).
type Entry = { body: string; etag: string; pageIds: string[]; expires: number }

const TTL_MS = 5_000
const MAX_ENTRIES = 500
const cache = new Map<string, Entry>()

export function boardCacheGet(key: string): { body: string; etag: string } | null {
  const hit = cache.get(key)
  if (!hit) return null
  if (hit.expires <= Date.now()) {
    cache.delete(key)
    return null
  }
  return hit
}

export function boardCacheSet(key: string, body: string, etag: string, pageIds: string[]) {
  if (cache.size >= MAX_ENTRIES) {
    // drop expired first, then oldest; entries live 5s so this stays tiny
    const now = Date.now()
    for (const [k, v] of cache) if (v.expires <= now) cache.delete(k)
    while (cache.size >= MAX_ENTRIES) {
      const oldest = cache.keys().next().value
      if (oldest === undefined) break
      cache.delete(oldest)
    }
  }
  cache.set(key, { body, etag, pageIds, expires: Date.now() + TTL_MS })
}

// Guest page data (pages + their public items), keyed by the requested
// sofreh id. Per-guest state (own item, move window) is never cached.
type PageEntry<T> = { value: T; pageIds: string[]; expires: number }
const pageCache = new Map<string, PageEntry<unknown>>()

export function guestPagesCacheGet<T>(key: string): T | null {
  const hit = pageCache.get(key) as PageEntry<T> | undefined
  if (!hit) return null
  if (hit.expires <= Date.now()) {
    pageCache.delete(key)
    return null
  }
  return hit.value
}

export function guestPagesCacheSet<T>(key: string, value: T, pageIds: string[]) {
  if (pageCache.size >= MAX_ENTRIES) {
    const now = Date.now()
    for (const [k, v] of pageCache) if (v.expires <= now) pageCache.delete(k)
    while (pageCache.size >= MAX_ENTRIES) {
      const oldest = pageCache.keys().next().value
      if (oldest === undefined) break
      pageCache.delete(oldest)
    }
  }
  pageCache.set(key, { value, pageIds, expires: Date.now() + TTL_MS })
}

export function boardCacheBust(pageId: string) {
  for (const [k, v] of cache) if (v.pageIds.includes(pageId)) cache.delete(k)
  for (const [k, v] of pageCache) if (v.pageIds.includes(pageId)) pageCache.delete(k)
}
