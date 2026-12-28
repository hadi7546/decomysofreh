import { useCallback, useLayoutEffect, useMemo, useSyncExternalStore } from "react"

import { toastManager } from "@/components/ui/toast"
import { BlobUrlCache } from "@/lib/blob-url-cache"
import { openBytes, openFileBytes, openFileMeta, type FileEnc, type FileMeta } from "@/lib/e2e"

import type { OwnerItem } from "./types"

type Kind = "audio" | "file"

function attachmentSource(item: OwnerItem, kind: Kind) {
  const descriptor = kind === "audio" ? item.audioEnc : item.fileEnc
  return descriptor ? JSON.stringify([kind, item.id, descriptor]) : null
}

export function useOwnerAttachments(key: CryptoKey | null | undefined, items: OwnerItem[]) {
  // A URL is safe to reuse only for the same key and sealed attachment.
  const cache = useMemo(() => new BlobUrlCache(), [key])
  // The list and the preview can ask for metadata at the same time.
  const readMeta = useMemo(() => {
    const pending = new WeakMap<FileEnc, Promise<FileMeta | null>>()
    return (descriptor: FileEnc) => {
      if (!key) return Promise.resolve(null)
      const existing = pending.get(descriptor)
      if (existing) return existing
      const result = openFileMeta(key, descriptor).catch(() => {
        pending.delete(descriptor)
        return null
      })
      pending.set(descriptor, result)
      return result
    }
  }, [key])
  const entries = useSyncExternalStore(cache.subscribe, cache.getSnapshot, cache.getSnapshot)

  useLayoutEffect(() => {
    return () => cache.retain(new Set())
  }, [cache])

  useLayoutEffect(() => {
    const active = new Set<string>()
    if (key) {
      for (const item of items) {
        const audio = attachmentSource(item, "audio")
        const file = attachmentSource(item, "file")
        if (audio) active.add(audio)
        if (file) active.add(file)
      }
    }
    cache.retain(active)
  }, [cache, items, key])

  const load = useCallback((item: OwnerItem, kind: Kind) => {
    const source = attachmentSource(item, kind)
    if (!key || !source) return
    void cache.load(source, async (signal) => {
      const res = await fetch("/api/item/" + item.id + "/" + kind, { signal })
      if (!res.ok) throw new Error("Attachment request failed")
      const bytes = new Uint8Array(await res.arrayBuffer())
      signal.throwIfAborted()
      if (kind === "audio" && item.audioEnc) {
        const plain = await openBytes(key, item.audioEnc, bytes)
        return new Blob([plain], { type: item.audioEnc.mime })
      }
      if (!item.fileEnc) throw new Error("Missing file descriptor")
      const plain = await openFileBytes(key, item.fileEnc, bytes)
      signal.throwIfAborted()
      const meta = await readMeta(item.fileEnc)
      return new Blob([plain], { type: meta?.mime || "application/octet-stream" })
    }, () => toastManager.add({
      title: kind === "audio" ? "صدا باز نشد، دوباره امتحان کن." : "عکس باز نشد، دوباره امتحان کن.",
      type: "error",
    }))
  }, [cache, key, readMeta])

  function get(item: OwnerItem | null, kind: Kind) {
    const source = item && attachmentSource(item, kind)
    return { url: source ? entries.get(source) : undefined, busy: !!source && entries.has(source) && !entries.get(source) }
  }

  return { load, get, readMeta }
}
