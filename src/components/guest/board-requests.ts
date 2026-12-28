import type { PublicItem, Sofreh } from "@/lib/catalog"

export type BoardPage = { sofreh: Sofreh; items: PublicItem[] }
export type PublicBoardPage = Pick<Sofreh, "id" | "design" | "image" | "hideNames" | "cat" | "catPosition" | "catMovable" | "catX" | "catY" | "snow"> & { items: PublicItem[] }

export function createBoardRequests(id: string, initialETag: string | null = null) {
  let etag = initialETag
  let poll: AbortController | null = null
  let mutation: AbortController | null = null

  return {
    async refresh(signal: AbortSignal, update: (pages: PublicBoardPage[]) => void, request = fetch) {
      if (signal.aborted || mutation || poll) return
      const controller = new AbortController()
      poll = controller
      const abort = () => controller.abort()
      signal.addEventListener("abort", abort, { once: true })
      try {
        const response = await request("/api/sofreh/" + id + "/items", {
          signal: controller.signal,
          cache: "no-store",
          headers: etag ? { "If-None-Match": etag } : undefined,
        })
        if (response.status === 304 || !response.ok || controller.signal.aborted) return
        const data = await response.json()
        if (controller.signal.aborted || !Array.isArray(data?.pages) || !data.pages.length) return
        etag = response.headers.get("ETag")
        update(data.pages)
      } catch {
        // Keep the last board on failed, canceled, or invalid responses.
      } finally {
        signal.removeEventListener("abort", abort)
        if (poll === controller) poll = null
      }
    },
    beginMutation() {
      if (mutation) return null
      poll?.abort()
      poll = null
      etag = null
      const controller = new AbortController()
      mutation = controller
      return {
        signal: controller.signal,
        finish() {
          if (mutation === controller) mutation = null
        },
      }
    },
    dispose() {
      poll?.abort()
      mutation?.abort()
      poll = mutation = null
    },
  }
}
