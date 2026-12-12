import { readFile } from "node:fs/promises"
import { join } from "node:path"

import satori from "satori"
import sharp from "sharp"

import { carpetSvg } from "@/components/art/carpets"
import { ITEM_ART_BOX, itemSvg } from "@/components/art/items"
import { CARPETS, ITEMS, type CarpetKey, type ItemKind } from "@/lib/catalog"
import { countChainItems, getSofreh, placedItems, sofrehPages, UPLOAD_DIR } from "@/lib/db"
import { getS3Object } from "@/lib/s3"
import { BoundedPromiseCache } from "@/lib/bounded-cache"

// Per-sofreh share image: the sofreh's own board (uploaded photo, or the
// carpet design the owner chose) with the first page's placed gifts drawn on
// it at their real positions, no guest names, beside «سفره‌ی یلدای {name}»
// and the gift count. Rendered with current satori + sharp instead of
// next/og: the satori copy bundled with Next (0.29) reverses Persian word
// order and breaks ZWNJ compounds, current satori shapes RTL correctly.
// Fonts are bundled TTFs (satori cannot use the site's woff2). Unknown or
// hidden ids 404, like the guest page.
export const runtime = "nodejs"
export const alt = "سفره‌ی یلدا"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

const fa = (n: number) => n.toLocaleString("fa-IR")

// Board panel on the card, and the raster size behind it (2x for sharpness).
const PANEL = { width: 360, height: 480 }

// A placed gift is 15% of the board width on the real board, centered on its
// stored x/y; the raster carries ITEM_ART_BOX units (art + shadow padding),
// so the image box scales up by that ratio to keep the gift itself 15%.
const GIFT_PX = PANEL.width * 0.15
const GIFT_IMG = (GIFT_PX * ITEM_ART_BOX) / 64

// One raster per gift kind, cached across requests. Unknown kinds and any
// rasterizing failure resolve to null and that gift is skipped, never a 500.
const giftImages = new Map<string, Promise<string | null>>()
function giftImage(kind: string): Promise<string | null> {
  let pending = giftImages.get(kind)
  if (!pending) {
    pending = (async () => {
      try {
        if (!(kind in ITEMS)) return null
        const markup = itemSvg(kind as ItemKind, 108)
        if (!markup) return null
        const png = await sharp(Buffer.from(markup)).png().toBuffer()
        return "data:image/png;base64," + png.toString("base64")
      } catch {
        return null
      }
    })()
    giftImages.set(kind, pending)
  }
  return pending
}

// Loaded lazily inside the handler: evaluating this module for metadata
// resolution must not touch the filesystem.
let fontsPromise: Promise<[Buffer, Buffer]> | null = null
function loadFonts() {
  fontsPromise ??= Promise.all([
    readFile(new URL("./Vazirmatn-Regular.ttf", import.meta.url)),
    readFile(new URL("./Vazirmatn-ExtraBold.ttf", import.meta.url)),
  ])
  return fontsPromise
}

function Pomegranate({ px }: { px: number }) {
  return (
    <svg width={px} height={px} viewBox="0 0 64 64">
      <g stroke="#2a1611" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
        <path d="M25 17 L26 9 L29.5 14 L32 8 L34.5 14 L38 9 L39 17 Z" fill="#8f1b25" />
        <circle cx="31" cy="35" r="19" fill="#b8232f" />
        <ellipse cx="23.5" cy="29" rx="4" ry="6.5" fill="#e2545c" opacity=".7" stroke="none" />
        <path d="M40 22 Q44 30 42 40" stroke="#8f1b25" strokeWidth="1.6" fill="none" />
      </g>
      <g stroke="#2a1611" strokeWidth="1.2">
        <ellipse cx="51" cy="47" rx="3" ry="3.6" fill="#d8343f" />
        <ellipse cx="55" cy="52" rx="3" ry="3.6" fill="#d8343f" />
        <ellipse cx="48" cy="53" rx="3" ry="3.6" fill="#d8343f" />
      </g>
      <g fill="#f7a3a6">
        <circle cx="50.1" cy="45.8" r=".9" />
        <circle cx="54.1" cy="50.8" r=".9" />
        <circle cx="47.1" cy="51.8" r=".9" />
      </g>
    </svg>
  )
}

// The board visual as a PNG data URI for satori (which cannot decode webp).
// Uploaded photo: same S3-first read as the image route, since the local copy
// is deleted once mirrored. Chosen design: the app's own Carpet SVG,
// rasterized by sharp. Any failure returns null and the card falls back to a
// pomegranate panel instead of erroring. Cached per design/photo: the same
// eight carpets serve every sofreh, and rasterizing one per request was
// burning the single server core under share traffic.
// Bounded: 8 designs are tiny, but every uploaded photo is its own entry
// (a 720x960 PNG data URI, up to ~2MB), so cap entries and total bytes
// with LRU eviction instead of growing for the life of the process.
const boardImages = new BoundedPromiseCache(48, 24 * 1024 * 1024)
function boardImage(sofreh: { design: string; image: string | null }): Promise<string | null> {
  const cacheKey = sofreh.design === "upload" ? "upload:" + sofreh.image : "design:" + sofreh.design
  return boardImages.get(cacheKey, () => renderBoardImage(sofreh))
}

async function renderBoardImage(sofreh: { design: string; image: string | null }): Promise<string | null> {
  try {
    if (sofreh.design === "upload") {
      if (!sofreh.image || !/^[a-f0-9]{32}\.webp$/.test(sofreh.image)) return null
      const body =
        (await getS3Object("uploads/" + sofreh.image)) ??
        (await readFile(join(/*turbopackIgnore: true*/ UPLOAD_DIR, sofreh.image)).catch(() => null))
      if (!body) return null
      const png = await sharp(body, { limitInputPixels: 8_000_000 })
        .resize(PANEL.width * 2, PANEL.height * 2, { fit: "cover" })
        .png()
        .toBuffer()
      return "data:image/png;base64," + png.toString("base64")
    }
    if (!(sofreh.design in CARPETS)) return null
    const markup = carpetSvg(sofreh.design as CarpetKey, PANEL.width * 2, PANEL.height * 2)
    const png = await sharp(Buffer.from(markup)).png().toBuffer()
    return "data:image/png;base64," + png.toString("base64")
  } catch {
    return null
  }
}

// Rendered cards, cached in-process. Every share-button mount prefetches
// this image and every messenger crawler fetches it again, so an uncached
// satori+sharp render per request saturated the single server core. The
// key carries everything the card shows (name, design/photo, gift count,
// first-page gifts at their positions), so a changed sofreh renders fresh
// and an unchanged one is served from memory. Capped: a card is a few
// hundred KB, so 120 cards stay around 36MB of the 512MB container.
const cardCache = new Map<string, Promise<Buffer>>()
const CARD_CACHE_MAX = 120

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const sofreh = getSofreh(id)
  if (!sofreh) return new Response(null, { status: 404 })
  const total = countChainItems(id)
  // First physical page only, even when the shared link is a later page.
  const firstPage = sofrehPages(id)[0]
  const placed = firstPage ? placedItems(firstPage.id) : []
  const signature = [
    id,
    sofreh.name,
    sofreh.design,
    sofreh.image ?? "",
    total,
    placed.map((item) => item.kind + ":" + item.x.toFixed(3) + ":" + item.y.toFixed(3)).join(","),
  ].join("|")
  let pending = cardCache.get(signature)
  if (pending) {
    // Refresh recency so hot sofrehs survive eviction.
    cardCache.delete(signature)
    cardCache.set(signature, pending)
  } else {
    pending = renderCard(sofreh, total, placed)
    cardCache.set(signature, pending)
    if (cardCache.size > CARD_CACHE_MAX) {
      const oldest = cardCache.keys().next().value
      if (oldest !== undefined) cardCache.delete(oldest)
    }
    pending.catch(() => cardCache.delete(signature))
  }
  const png = await pending
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=600" },
  })
}

async function renderCard(
  sofreh: { name: string; design: string; image: string | null },
  total: number,
  placed: { kind: string; x: number; y: number }[]
): Promise<Buffer> {
  const title = "سفره‌ی یلدای " + sofreh.name
  const line = total
    ? fa(total) + " نفر این سفره رو برای " + sofreh.name + " چیدن"
    : "هنوز کسی چیزی نچیده. اولی تو باش."
  const titleSize = title.length > 34 ? 46 : title.length > 26 ? 54 : title.length > 19 ? 64 : 74
  const [regular, extraBold] = await loadFonts()
  const board = await boardImage(sofreh)
  const gifts = (
    await Promise.all(
      placed.map(async (item) => {
        if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) return null
        const src = await giftImage(item.kind)
        return src ? { src, x: item.x, y: item.y } : null
      })
    )
  ).filter((g): g is { src: string; x: number; y: number } => g !== null)
  const svg = await satori(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: "#0d0a08",
        backgroundImage: "radial-gradient(circle at 72% 38%, rgba(231,180,90,0.14), rgba(13,10,8,0) 62%)",
        fontFamily: "Vazirmatn",
        color: "#f6eddd",
        padding: "56px 64px",
        gap: 56,
      }}
    >
      <div
        style={{
          display: "flex",
          position: "relative",
          width: PANEL.width,
          height: PANEL.height,
          flexShrink: 0,
          borderRadius: 18,
          overflow: "hidden",
          border: "2px solid rgba(231,180,90,0.35)",
          boxShadow: "0 28px 50px -18px rgba(0,0,0,0.85)",
          backgroundColor: "#2a0f12",
        }}
      >
        {board ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={board} width={PANEL.width} height={PANEL.height} style={{ objectFit: "cover" }} alt="" />
        ) : (
          <div
            style={{
              display: "flex",
              width: "100%",
              height: "100%",
              alignItems: "center",
              justifyContent: "center",
              backgroundImage: "radial-gradient(circle at 50% 42%, rgba(231,180,90,0.18), rgba(42,15,18,0) 65%)",
            }}
          >
            <Pomegranate px={210} />
          </div>
        )}
        {gifts.map((gift, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={i}
            src={gift.src}
            alt=""
            style={{
              position: "absolute",
              left: gift.x * PANEL.width - GIFT_IMG / 2,
              top: gift.y * PANEL.height - GIFT_IMG / 2,
              width: GIFT_IMG,
              height: GIFT_IMG,
            }}
          />
        ))}
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          justifyContent: "center",
          width: 656,
          flexShrink: 0,
          direction: "rtl",
        }}
      >
        <Pomegranate px={92} />
        <div
          style={{
            marginTop: 26,
            width: "100%",
            fontSize: titleSize,
            fontWeight: 800,
            lineHeight: 1.35,
            textAlign: "right",
            direction: "rtl",
          }}
        >
          {title}
        </div>
        <div style={{ marginTop: 16, width: "100%", fontSize: 34, lineHeight: 1.5, color: "#cfbea6", textAlign: "right", direction: "rtl" }}>{line}</div>
        <div
          style={{
            marginTop: 44,
            display: "flex",
            alignItems: "center",
            gap: 10,
            fontSize: 30,
            fontWeight: 800,
            color: "#e7b45a",
            direction: "rtl",
          }}
        >
          <Pomegranate px={38} />
          <div>سفره‌مو بچین</div>
        </div>
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: "Vazirmatn", data: regular, weight: 400, style: "normal" },
        { name: "Vazirmatn", data: extraBold, weight: 800, style: "normal" },
      ],
    }
  )
  return sharp(Buffer.from(svg)).png().toBuffer()
}
