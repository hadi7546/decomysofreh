import { useCallback, useLayoutEffect, useMemo, useSyncExternalStore } from "react"

import { toastManager } from "@/components/ui/toast"
import { isVideoEnc, openBytes, openFileBytes, openFileMeta, openVideoBytes, type FileEnc, type FileMeta } from "@/lib/e2e"

import { AttachmentCache } from "./attachment-cache"
import type { OwnerItem } from "./types"

type Kind = "audio" | "file" | "video"
const KINDS: Kind[] = ["audio", "file", "video"]

function attachmentSource(item: OwnerItem, kind: Kind) {
  const descriptor = item[`${kind}Enc`]
  return descriptor ? JSON.stringify([kind, item.id, descriptor]) : null
}

export type Attachment = { url: string | undefined; busy: boolean }

export function useOwnerAttachments(key: CryptoKey | null | undefined, items: OwnerItem[]) {
  // A decrypted preview can be reused only for the same key and sealed attachment.
  const cache = useMemo(() => new AttachmentCache(), [key])
  const entries = useSyncExternalStore(cache.subscribe, cache.getSnapshot, cache.getSnapshot)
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

  useLayoutEffect(() => () => cache.retain(new Set()), [cache])

  useLayoutEffect(() => {
    const active = new Set<string>()
    if (key) {
      for (const item of items) {
        for (const kind of KINDS) {
          const source = attachmentSource(item, kind)
          if (source) active.add(source)
        }
      }
    }
    cache.retain(active)
  }, [cache, key, items])

  const read = useCallback((item: OwnerItem, kind: Kind, options?: { preview?: boolean; error?: string }) => {
    const source = attachmentSource(item, kind)
    if (!key || !source) return Promise.resolve(null)
    const error = options?.error
    return cache.load(source, async (signal) => {
      const res = await fetch("/api/item/" + item.id + "/" + kind, { signal })
      if (!res.ok) throw new Error("Attachment request failed")
      const bytes = new Uint8Array(await res.arrayBuffer())
      signal.throwIfAborted()
      if (kind === "audio" && item.audioEnc) {
        return new Blob([await openBytes(key, item.audioEnc, bytes)], { type: item.audioEnc.mime })
      }
      if (kind === "video" && isVideoEnc(item.videoEnc)) {
        return new Blob([await openVideoBytes(key, item.videoEnc, bytes)], { type: item.videoEnc.mime })
      }
      if (kind !== "file" || !item.fileEnc) throw new Error("Missing attachment descriptor")
      const plain = await openFileBytes(key, item.fileEnc, bytes)
      signal.throwIfAborted()
      const meta = await readMeta(item.fileEnc)
      return new Blob([plain], { type: meta?.mime || "application/octet-stream" })
    }, {
      preview: options?.preview,
      onError: error ? () => toastManager.add({ title: error, type: "error" }) : undefined,
    })
  }, [cache, key, readMeta])

  function get(item: OwnerItem | null, kind: Kind): Attachment {
    const source = item && attachmentSource(item, kind)
    const url = source ? entries.get(source) : undefined
    return { url, busy: !!source && entries.has(source) && !url }
  }

  const previewFile = useCallback(async (item: OwnerItem, silent = false) => {
    const source = attachmentSource(item, "file")
    if (!source) return null
    const blob = await read(item, "file", {
      preview: true,
      error: silent ? undefined : "عکس باز نشد، دوباره امتحان کن.",
    })
    return blob ? cache.getSnapshot().get(source) ?? null : null
  }, [cache, read])

  return { read, get, readMeta, previewFile }
}
