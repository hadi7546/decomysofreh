import { itemArtSvg } from "@/components/art/items"
import { ITEMS, type ItemKind } from "@/lib/catalog"

// Gift art as a cached SVG image, like the carpet designs: inline SVG made
// every sofreh page carry ~2KB of markup per placed gift and cost the
// server thousands of rendered nodes per request. Serialized once per kind
// in-process; browsers cache it for a day.
export const runtime = "nodejs"

const cache = new Map<string, string>()

export async function GET(_req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params
  if (!Object.hasOwn(ITEMS, kind)) return new Response(null, { status: 404 })
  let body = cache.get(kind)
  if (!body) {
    body = itemArtSvg(kind as ItemKind) ?? ""
    cache.set(kind, body)
  }
  return new Response(body, {
    headers: {
      "Content-Type": "image/svg+xml",
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
    },
  })
}
