// Client-side share card: the same 1200x630 picture the OG route renders,
// drawn on the user's device with canvas so sharing costs the server
// nothing. Any failure returns null and the caller falls back to fetching
// the server image, then to link-only.
import { ITEM_ART_BOX, itemSvg } from "@/components/art/items"
import { LOGO_MARK_SVG } from "@/components/logo"
import { CDN_BASE, designImage, type CarpetKey, type ItemKind, type SofrehLanguage } from "@/lib/catalog"

export type ShareCard = {
  design: CarpetKey | "upload"
  imageSrc?: string | null
  items: { kind: ItemKind; x: number; y: number }[]
  count: number
  language?: SofrehLanguage
}

const W = 1200
const H = 630
const PANEL = { x: 64, y: 75, width: 360, height: 480 }
const GIFT_IMG = ((PANEL.width * 0.15) * ITEM_ART_BOX) / 64
const fa = (n: number) => n.toLocaleString("fa-IR")
// English cards mirror the page: Instrument Serif title, Google Sans Flex
// body. The serif family name lives in the next/font CSS variable.
function englishTitleFamily(bodyFamily: string): string {
  const serif = getComputedStyle(document.documentElement).getPropertyValue("--font-instrument-serif").trim()
  return serif || bodyFamily
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    // Board images come from the CDN host now; without CORS the canvas
    // would taint and toBlob would throw. The cdn vhost allows this
    // origin. If the CDN load fails, retry the same path same-origin
    // before giving up to the caller's server-image fallback.
    if (CDN_BASE && src.startsWith(CDN_BASE + "/")) img.crossOrigin = "anonymous"
    img.onload = () => resolve(img)
    img.onerror = () => {
      if (CDN_BASE && src.startsWith(CDN_BASE + "/")) resolve(loadImage(src.slice(CDN_BASE.length)))
      else resolve(null)
    }
    img.src = src
  })
}

const svgImage = (markup: string) => loadImage("data:image/svg+xml;charset=utf-8," + encodeURIComponent(markup))

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  let line = ""
  for (const word of text.split(" ")) {
    const next = line ? line + " " + word : word
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  return lines
}

export async function renderShareImage(name: string, card: ShareCard): Promise<File | null> {
  try {
    const canvas = document.createElement("canvas")
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext("2d")
    if (!ctx) return null

    const family = getComputedStyle(document.body).fontFamily.split(",")[0].trim() || "sans-serif"
    const titleFamily = card.language === "en" ? englishTitleFamily(family) : family
    await Promise.race([
      Promise.all([document.fonts.load(`800 74px ${family}`), document.fonts.load(`400 74px ${titleFamily}`), document.fonts.load(`400 34px ${family}`)]),
      new Promise((r) => setTimeout(r, 1500)),
    ]).catch(() => null)

    // background + warm glow, like the OG card
    ctx.fillStyle = "#0d0a08"
    ctx.fillRect(0, 0, W, H)
    const glow = ctx.createRadialGradient(W * 0.72, H * 0.38, 0, W * 0.72, H * 0.38, W * 0.62)
    glow.addColorStop(0, "rgba(231,180,90,0.14)")
    glow.addColorStop(1, "rgba(13,10,8,0)")
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, W, H)

    // board panel
    ctx.save()
    ctx.shadowColor = "rgba(0,0,0,0.85)"
    ctx.shadowBlur = 50
    ctx.shadowOffsetY = 28
    roundRect(ctx, PANEL.x, PANEL.y, PANEL.width, PANEL.height, 18)
    ctx.fillStyle = "#2a0f12"
    ctx.fill()
    ctx.restore()

    const boardSrc = card.design === "upload" ? card.imageSrc : designImage(card.design, 540)
    const board = boardSrc ? await loadImage(boardSrc) : null
    ctx.save()
    roundRect(ctx, PANEL.x, PANEL.y, PANEL.width, PANEL.height, 18)
    ctx.clip()
    if (board) {
      const scale = Math.max(PANEL.width / board.naturalWidth, PANEL.height / board.naturalHeight)
      const dw = board.naturalWidth * scale
      const dh = board.naturalHeight * scale
      ctx.drawImage(board, PANEL.x + (PANEL.width - dw) / 2, PANEL.y + (PANEL.height - dh) / 2, dw, dh)
    }
    // gifts at their real positions, no names
    const kinds = [...new Set(card.items.map((i) => i.kind))]
    const art = new Map<string, HTMLImageElement | null>()
    await Promise.all(
      kinds.map(async (kind) => {
        const markup = itemSvg(kind, 162)
        art.set(kind, markup ? await svgImage(markup) : null)
      })
    )
    for (const item of card.items) {
      const img = art.get(item.kind)
      if (!img || !Number.isFinite(item.x) || !Number.isFinite(item.y)) continue
      ctx.drawImage(img, PANEL.x + item.x * PANEL.width - GIFT_IMG / 2, PANEL.y + item.y * PANEL.height - GIFT_IMG / 2, GIFT_IMG, GIFT_IMG)
    }
    ctx.restore()
    roundRect(ctx, PANEL.x, PANEL.y, PANEL.width, PANEL.height, 18)
    ctx.strokeStyle = "rgba(231,180,90,0.35)"
    ctx.lineWidth = 2
    ctx.stroke()

    // text column, right-aligned RTL like the OG card
    const right = W - 64
    const colWidth = 656
    const pom = await svgImage(LOGO_MARK_SVG)
    const en = card.language === "en"
    const title = en ? name + "'s Yalda sofreh" : "سفره‌ی یلدای " + name
    const titleSize = title.length > 34 ? 46 : title.length > 26 ? 54 : title.length > 19 ? 64 : 74
    ctx.font = `${en ? 400 : 800} ${titleSize}px ${titleFamily}`
    const titleLines = wrap(ctx, title, colWidth)
    const line = en ? (card.count ? card.count + (card.count === 1 ? " person" : " people") + " set this sofreh for " + name : "No one has placed anything yet. Be the first.") : card.count ? fa(card.count) + " نفر این سفره رو برای " + name + " چیدن" : "هنوز کسی چیزی نچیده. اولی تو باش."
    ctx.font = `400 34px ${family}`
    const lineLines = wrap(ctx, line, colWidth)
    const blockH = 92 + 26 + titleLines.length * titleSize * 1.35 + 16 + lineLines.length * 51 + 44 + 38
    let y = (H - blockH) / 2
    ctx.direction = en ? "ltr" : "rtl"
    ctx.textAlign = "right"
    ctx.textBaseline = "top"
    if (pom) ctx.drawImage(pom, right - 92, y, 92, 92)
    y += 92 + 26
    ctx.font = `${en ? 400 : 800} ${titleSize}px ${titleFamily}`
    ctx.fillStyle = "#f6eddd"
    for (const l of titleLines) {
      ctx.fillText(l, right, y)
      y += titleSize * 1.35
    }
    y += 16
    ctx.font = `400 34px ${family}`
    ctx.fillStyle = "#cfbea6"
    for (const l of lineLines) {
      ctx.fillText(l, right, y)
      y += 51
    }
    y += 44
    ctx.font = `800 30px ${family}`
    ctx.fillStyle = "#e7b45a"
    const brand = en ? "DecoMySofreh" : "سفره‌مو بچین"
    ctx.fillText(brand, right, y + 2)
    if (pom) ctx.drawImage(pom, right - ctx.measureText(brand).width - 10 - 38, y, 38, 38)

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"))
    return blob ? new File([blob], "sofreh.png", { type: "image/png" }) : null
  } catch {
    return null
  }
}

// Instagram story format (1080x1920): board large in frame, name, gift
// count, branding and the site address spelled out, since stories cannot
// carry a tappable link for most users. Same client-side canvas approach.
export async function renderStoryImage(name: string, card: ShareCard): Promise<File | null> {
  try {
    const canvas = document.createElement("canvas")
    canvas.width = 1080
    canvas.height = 1920
    const ctx = canvas.getContext("2d")
    if (!ctx) return null
    const family = getComputedStyle(document.body).fontFamily.split(",")[0].trim() || "sans-serif"
    const titleFamily = card.language === "en" ? englishTitleFamily(family) : family
    await Promise.race([
      Promise.all([document.fonts.load(`800 92px ${family}`), document.fonts.load(`400 92px ${titleFamily}`), document.fonts.load(`400 44px ${family}`)]),
      new Promise((r) => setTimeout(r, 1500)),
    ]).catch(() => null)

    ctx.fillStyle = "#0d0a08"
    ctx.fillRect(0, 0, 1080, 1920)
    const glow = ctx.createRadialGradient(540, 760, 0, 540, 760, 900)
    glow.addColorStop(0, "rgba(231,180,90,0.16)")
    glow.addColorStop(1, "rgba(13,10,8,0)")
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, 1080, 1920)

    const pom = await svgImage(LOGO_MARK_SVG)
    const en = card.language === "en"
    ctx.direction = en ? "ltr" : "rtl"
    ctx.textAlign = "center"
    ctx.textBaseline = "top"
    if (pom) ctx.drawImage(pom, 540 - 70, 210, 140, 140)

    const title = en ? name + "'s Yalda sofreh" : "سفره‌ی یلدای " + name
    const titleSize = title.length > 30 ? 64 : title.length > 22 ? 76 : 92
    ctx.font = `${en ? 400 : 800} ${titleSize}px ${titleFamily}`
    ctx.fillStyle = "#f6eddd"
    let y = 385
    for (const l of wrap(ctx, title, 920)) {
      ctx.fillText(l, 540, y)
      y += titleSize * 1.35
    }

    const panel = { x: 140, y: Math.max(y + 40, 620), width: 800, height: 1067 }
    if (panel.y + panel.height > 1640) panel.y = 1640 - panel.height
    ctx.save()
    ctx.shadowColor = "rgba(0,0,0,0.85)"
    ctx.shadowBlur = 70
    ctx.shadowOffsetY = 36
    roundRect(ctx, panel.x, panel.y, panel.width, panel.height, 28)
    ctx.fillStyle = "#2a0f12"
    ctx.fill()
    ctx.restore()
    const boardSrc = card.design === "upload" ? card.imageSrc : designImage(card.design, 1080)
    const board = boardSrc ? await loadImage(boardSrc) : null
    ctx.save()
    roundRect(ctx, panel.x, panel.y, panel.width, panel.height, 28)
    ctx.clip()
    if (board) {
      const scale = Math.max(panel.width / board.naturalWidth, panel.height / board.naturalHeight)
      const dw = board.naturalWidth * scale
      const dh = board.naturalHeight * scale
      ctx.drawImage(board, panel.x + (panel.width - dw) / 2, panel.y + (panel.height - dh) / 2, dw, dh)
    }
    const giftImg = ((panel.width * 0.15) * ITEM_ART_BOX) / 64
    const kinds = [...new Set(card.items.map((i) => i.kind))]
    const art = new Map<string, HTMLImageElement | null>()
    await Promise.all(
      kinds.map(async (kind) => {
        const markup = itemSvg(kind, 270)
        art.set(kind, markup ? await svgImage(markup) : null)
      })
    )
    for (const item of card.items) {
      const img = art.get(item.kind)
      if (!img || !Number.isFinite(item.x) || !Number.isFinite(item.y)) continue
      ctx.drawImage(img, panel.x + item.x * panel.width - giftImg / 2, panel.y + item.y * panel.height - giftImg / 2, giftImg, giftImg)
    }
    ctx.restore()
    roundRect(ctx, panel.x, panel.y, panel.width, panel.height, 28)
    ctx.strokeStyle = "rgba(231,180,90,0.35)"
    ctx.lineWidth = 3
    ctx.stroke()

    const line = en ? (card.count ? card.count + (card.count === 1 ? " person" : " people") + " set this sofreh for " + name : "No one has placed anything yet. Be the first.") : card.count ? fa(card.count) + " نفر این سفره رو برای " + name + " چیدن" : "هنوز کسی چیزی نچیده. اولی تو باش."
    ctx.font = `400 44px ${family}`
    ctx.fillStyle = "#cfbea6"
    ctx.fillText(line, 540, panel.y + panel.height + 36)

    ctx.font = `800 46px ${family}`
    ctx.fillStyle = "#e7b45a"
    const brand = en ? "DecoMySofreh" : "سفره‌مو بچین"
    const brandW = ctx.measureText(brand).width
    ctx.fillText(brand, 540 + 34, 1762)
    if (pom) ctx.drawImage(pom, 540 + 34 - brandW / 2 - 68, 1756, 56, 56)
    ctx.direction = "ltr"
    ctx.font = `700 44px ${family}`
    ctx.fillStyle = "#f6eddd"
    ctx.fillText("decomysofreh.ir", 540, 1830)

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"))
    return blob ? new File([blob], "sofreh-story.png", { type: "image/png" }) : null
  } catch {
    return null
  }
}
