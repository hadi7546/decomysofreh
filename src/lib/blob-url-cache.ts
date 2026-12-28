type Entry = { controller: AbortController; url?: string }

export class BlobUrlCache {
  private entries = new Map<string, Entry>()
  private sources = new Set<string>()
  private listeners = new Set<() => void>()
  private snapshot: ReadonlyMap<string, string | undefined> = new Map()

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getSnapshot = () => this.snapshot

  private publish() {
    this.snapshot = new Map(Array.from(this.entries, ([source, entry]) => [source, entry.url]))
    for (const listener of this.listeners) listener()
  }

  retain(sources: Set<string>) {
    this.sources = sources
    let changed = false
    for (const [source, entry] of this.entries) {
      if (sources.has(source)) continue
      this.entries.delete(source)
      entry.controller.abort()
      if (entry.url) URL.revokeObjectURL(entry.url)
      changed = true
    }
    if (changed) this.publish()
  }

  async load(source: string, fetchBlob: (signal: AbortSignal) => Promise<Blob>, onError: () => void) {
    if (!this.sources.has(source) || this.entries.has(source)) return
    const controller = new AbortController()
    const entry: Entry = { controller }
    this.entries.set(source, entry)
    this.publish()
    try {
      const blob = await fetchBlob(controller.signal)
      if (controller.signal.aborted) return
      entry.url = URL.createObjectURL(blob)
      this.publish()
    } catch {
      if (controller.signal.aborted) return
      this.entries.delete(source)
      this.publish()
      onError()
    }
  }
}
