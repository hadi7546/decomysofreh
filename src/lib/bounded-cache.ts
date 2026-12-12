// Bounded LRU cache for promise values (rendered images as data URIs).
// Caps both entry count and approximate bytes (the resolved string length),
// evicting least-recently-used first, so a long-lived process cannot grow
// the cache without limit. Failed/null results are not kept.
export class BoundedPromiseCache {
  private map = new Map<string, { pending: Promise<string | null>; bytes: number }>()
  private totalBytes = 0

  constructor(
    private maxEntries: number,
    private maxBytes: number,
  ) {}

  get(key: string, load: () => Promise<string | null>): Promise<string | null> {
    const hit = this.map.get(key)
    if (hit) {
      // refresh recency
      this.map.delete(key)
      this.map.set(key, hit)
      return hit.pending
    }
    const entry = { pending: load(), bytes: 0 }
    this.map.set(key, entry)
    entry.pending.then(
      (value) => {
        if (value === null) {
          if (this.map.get(key) === entry) this.map.delete(key)
          return
        }
        entry.bytes = value.length
        this.totalBytes += entry.bytes
        this.evict(key)
      },
      () => {
        if (this.map.get(key) === entry) this.map.delete(key)
      },
    )
    this.evict(key)
    return entry.pending
  }

  private evict(keep: string) {
    while (this.map.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      const oldest = this.map.keys().next().value
      if (oldest === undefined || oldest === keep) break
      const entry = this.map.get(oldest)!
      this.totalBytes -= entry.bytes
      this.map.delete(oldest)
    }
  }

  get size() {
    return this.map.size
  }

  get bytes() {
    return this.totalBytes
  }
}
