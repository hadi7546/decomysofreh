import sharp from "sharp"

import { carpetSvg } from "@/components/art/carpets"
import { CARPETS, type CarpetKey } from "@/lib/catalog"

// Pre-rendered carpet images: the picker thumbnails and the board background
// used to be inline SVG the phone had to draw (thousands of nodes in the
// create sheet). The art stays in carpets.tsx as the source; here it is
// rasterized once per design+size and cached in-process and by the browser.
// Widths: 240 picker thumbnail (grain-free, like the old SVG thumbs),
// 540/1080 board (full texture, 1080 covers a phone at full board width).
export const runtime = "nodejs"

const WIDTHS = new Set([240, 540, 1080])
const cache = new Map<string, Promise<Buffer>>()

function render(key: CarpetKey, w: number) {
  const cacheKey = key + "@" + w
  let hit = cache.get(cacheKey)
  if (!hit) {
    const markup = carpetSvg(key, w, (w / 3) * 4, w > 240)
    hit = sharp(Buffer.from(markup)).webp({ quality: 80 }).toBuffer()
    cache.set(cacheKey, hit)
  }
  return hit
}

export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  if (!Object.hasOwn(CARPETS, key)) return new Response(null, { status: 404 })
  const w = Number(new URL(req.url).searchParams.get("w") ?? 1080)
  if (!WIDTHS.has(w)) return new Response(null, { status: 400 })
  const body = await render(key as CarpetKey, w)
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
    },
  })
}
