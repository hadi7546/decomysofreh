type Entry = {
  controller: AbortController
  blob: Promise<Blob | null>
  preview: boolean
  onError?: () => void
  url?: string
}

type LoadOptions = { preview?: boolean; onError?: () => void }

export class AttachmentCache {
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
    this.snapshot = new Map(
      Array.from(this.entries).filter(([, entry]) => entry.preview)
        .map(([source, entry]) => [source, entry.url]),
    )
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
      changed ||= entry.preview
    }
    if (changed) this.publish()
  }

  load(source: string, fetchBlob: (signal: AbortSignal) => Promise<Blob>, options: LoadOptions = {}) {
    if (!this.sources.has(source)) return Promise.resolve(null)
    const existing = this.entries.get(source)
    if (existing) {
      if (options.preview && !existing.preview) {
        existing.preview = true
        this.publish()
      }
      existing.onError ??= options.onError
      return existing.blob
    }

    const controller = new AbortController()
    const { signal } = controller
    // Defer work until the entry is installed so even an immediate failure can be retried.
    const blob = Promise.resolve().then(async () => {
      try {
        signal.throwIfAborted()
        const result = await fetchBlob(signal)
        if (signal.aborted) return null
        if (entry.preview) {
          entry.url = URL.createObjectURL(result)
          this.publish()
        } else {
          // Exports share in-flight work without keeping all media in memory afterward.
          this.entries.delete(source)
        }
        return result
      } catch {
        if (signal.aborted) return null
        this.entries.delete(source)
        if (entry.preview) this.publish()
        entry.onError?.()
        return null
      }
    })
    const entry: Entry = { controller, blob, preview: options.preview ?? false, onError: options.onError }
    this.entries.set(source, entry)
    if (entry.preview) this.publish()
    return blob
  }
}
