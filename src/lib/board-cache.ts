// In-process 2s memo for the live board refresh body (GET
// /api/sofreh/[id]/items). Guests poll every 5s while placing; without
// this, every poll rebuilt every page, stringified, and hashed on the one
// request thread. Keyed by sofreh id + hide_names state; placement and
// move bust every entry whose chain contains the touched page, so the
// placer (and anyone polling that chain) sees fresh data immediately.
type Entry = { body: string; etag: string; pageIds: string[]; expires: number }

const TTL_MS = 2_000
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
    // drop expired first, then oldest; entries live 2s so this stays tiny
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

export function boardCacheBust(pageId: string) {
  for (const [k, v] of cache) if (v.pageIds.includes(pageId)) cache.delete(k)
}
