// Client-side PDF export of the owner's letters.
//
// Everything happens in the owner's browser after the letters are
// decrypted there: pages are painted on a canvas (so Persian shaping
// and RTL are exactly what the browser does), embedded as JPEGs, and
// If the owner opts in, the PDF is written with the standard
// security handler (V2/R3, RC4-128) keyed by their file password;
// otherwise it is a plain PDF. The server never sees the letters,
// the password, or the PDF.

export type PdfFal = {
  title: string
  couplets: [string, string][]
  summary: string | null
}

// A decrypted media file embedded in the PDF itself (EmbeddedFiles),
// so voice/video/file attachments travel with the export and do not
// depend on the site staying up.
export type PdfAttachment = {
  name: string // file name inside the PDF, guest-based
  mime: string
  data: Uint8Array
  desc?: string
}

// A note line under the letter; with `attachment` set it is painted
// gold and gets a clickable FileAttachment annotation over it.
export type PdfNote = string | { text: string; attachment: string }

export type PdfLetter = {
  guest: string
  kind: string
  text: string
  notes: PdfNote[] // e.g. "پیام صوتی داره" for non-text attachments
  fal?: PdfFal | null // the letter's Hafez fal, printed after the letter
  photo?: Blob | null // attached photo, painted into the letter's page
  attachments?: PdfAttachment[] // voice/video/file, embedded in the PDF
}

const W = 1240
const H = 1754
// Pages are painted at 120dpi instead of 150dpi: still crisp on a
// phone or in print, but each page bitmap and JPEG is far smaller.
const SCALE = 0.8
// A sofreh with hundreds of long letters makes hundreds of pages;
// those exports drop to about 95dpi so the file stays a sane size
// and a phone can actually finish building it.
const SCALE_MANY_PAGES = 0.62
// Selectable page themes. "dark" matches the site (warm near-black
// brown, cream ink, gold accents, sofreh-red touch); "cream" is a
// light paper version with the same accents; "white" is the plain
// print-friendly page.
export type PdfTheme = "dark" | "cream" | "white"

type Palette = {
  ink: string
  muted: string
  gold: string
  red: string
  bgTop: string
  bgBottom: string
  hair: string
  frame: string
  frameSoft: string
  glow: string
  diamondSoft: string
  diamondFaint: string
  logoStroke: string | null // null keeps the mark's own cream strokes
}

const PALETTES: Record<PdfTheme, Palette> = {
  dark: {
    ink: "#f6eddd", muted: "#b49b78", gold: "#e7b45a", red: "#c33b2e",
    bgTop: "#1d130b", bgBottom: "#0d0805", hair: "rgba(231,180,90,0.35)",
    frame: "rgba(231,180,90,0.55)", frameSoft: "rgba(231,180,90,0.22)",
    glow: "rgba(231,180,90,0.07)", diamondSoft: "rgba(231,180,90,0.75)",
    diamondFaint: "rgba(231,180,90,0.5)", logoStroke: null,
  },
  cream: {
    ink: "#33241a", muted: "#8a6d4f", gold: "#a8741f", red: "#b23a2e",
    bgTop: "#f8eed9", bgBottom: "#efdfc2", hair: "rgba(168,116,31,0.4)",
    frame: "rgba(168,116,31,0.6)", frameSoft: "rgba(168,116,31,0.28)",
    glow: "rgba(184,134,47,0.12)", diamondSoft: "rgba(168,116,31,0.8)",
    diamondFaint: "rgba(168,116,31,0.55)", logoStroke: "#a8741f",
  },
  white: {
    ink: "#2b2118", muted: "#9a8a7a", gold: "#c9973f", red: "#c33b2e",
    bgTop: "#ffffff", bgBottom: "#ffffff", hair: "#e8ded2",
    frame: "rgba(201,151,63,0.45)", frameSoft: "rgba(201,151,63,0.2)",
    glow: "rgba(201,151,63,0)", diamondSoft: "rgba(201,151,63,0.65)",
    diamondFaint: "rgba(201,151,63,0.4)", logoStroke: "#c9973f",
  },
}

const faNum = (n: number) => n.toLocaleString("fa-IR")

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  for (const para of text.split(/\n/)) {
    if (!para.trim()) {
      lines.push("")
      continue
    }
    let line = ""
    for (const word of para.split(/\s+/)) {
      const trial = line ? line + " " + word : word
      if (ctx.measureText(trial).width > maxWidth && line) {
        lines.push(line)
        line = word
      } else line = trial
    }
    if (line) lines.push(line)
  }
  return lines
}

async function loadLogo(pal: Palette): Promise<HTMLImageElement | null> {
  const { LOGO_MARK_SVG } = await import("@/components/logo")
  const svg = pal.logoStroke ? LOGO_MARK_SVG.replaceAll('stroke="#f3e5c8"', `stroke="${pal.logoStroke}"`) : LOGO_MARK_SVG
  const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

async function loadGandom(): Promise<void> {
  // Gandom is only needed for the PDF, so it is loaded on demand
  // instead of shipping with every page.
  try {
    if (![...document.fonts].some((f) => f.family === "Gandom")) {
      const face = new FontFace("Gandom", "url(/fonts/Gandom-FD.woff2) format('woff2')")
      document.fonts.add(await face.load())
    }
    await document.fonts.load("36px Gandom")
  } catch {
    // Fall back to the site font if the file cannot load.
  }
}

// Clickable note rects recorded while painting, in unscaled page
// coordinates (1240x1754, top-left origin); buildPdf maps them to
// PDF points for link + file-attachment annotations.
export type PdfLink = { page: number; x: number; y: number; w: number; h: number; attachment: string }

type Painter = { total: number; links: PdfLink[]; paint: (index: number, canvas: HTMLCanvasElement, scale?: number) => void }

async function loadPhoto(blob: Blob): Promise<HTMLImageElement | null> {
  const url = URL.createObjectURL(blob)
  try {
    return await new Promise((resolve) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = url
    })
  } finally {
    // The decoded bitmap stays usable after revoking in browsers.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}


// Carpet-style frame: double gold hairline with small diamond motifs
// in the corners and along the top/bottom edges. Pure canvas paths,
// cheap enough to paint on every page.
function diamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.lineTo(x + r, y)
  ctx.lineTo(x, y + r)
  ctx.lineTo(x - r, y)
  ctx.closePath()
  ctx.fill()
}

function paintFrame(ctx: CanvasRenderingContext2D, pal: Palette) {
  const grad = ctx.createLinearGradient(0, 0, 0, H)
  grad.addColorStop(0, pal.bgTop)
  grad.addColorStop(1, pal.bgBottom)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, W, H)
  // Soft warm glow behind the middle of the page.
  const glow = ctx.createRadialGradient(W / 2, H * 0.42, 60, W / 2, H * 0.42, W * 0.85)
  glow.addColorStop(0, pal.glow)
  glow.addColorStop(1, "rgba(231,180,90,0)")
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)

  ctx.strokeStyle = pal.frame
  ctx.lineWidth = 2.5
  ctx.strokeRect(38, 38, W - 76, H - 76)
  ctx.strokeStyle = pal.frameSoft
  ctx.lineWidth = 1.5
  ctx.strokeRect(52, 52, W - 104, H - 104)

  for (const [x, y] of [[38, 38], [W - 38, 38], [38, H - 38], [W - 38, H - 38]] as const) {
    diamond(ctx, x, y, 11, pal.gold)
    diamond(ctx, x, y, 5, pal.red)
  }
  for (let x = 38 + 124; x < W - 60; x += 124) {
    diamond(ctx, x, 38, 6, pal.diamondSoft)
    diamond(ctx, x, H - 38, 6, pal.diamondSoft)
  }
  for (let y = 38 + 146; y < H - 80; y += 146) {
    diamond(ctx, 38, y, 6, pal.diamondFaint)
    diamond(ctx, W - 38, y, 6, pal.diamondFaint)
  }
}

async function createPainter(sofrehName: string, letters: PdfLetter[], theme: PdfTheme = "dark"): Promise<Painter> {
  const pal = PALETTES[theme]
  await loadGandom()
  const logo = await loadLogo(pal)
  const font = (weight: number, size: number) => `${weight} ${size}px Gandom, Vazirmatn, system-ui, sans-serif`
  const marginX = 96
  const textW = W - marginX * 2
  const date = new Date().toLocaleDateString("fa-IR", { day: "numeric", month: "long", year: "numeric" })

  const measure = document.createElement("canvas").getContext("2d")!
  measure.font = font(400, 38)

  // One letter starts per page; its text, notes and fal are styled
  // blocks that flow onto following pages when they do not fit.
  type ColLine = {
    text: string
    size: number
    weight: number
    color: "ink" | "muted" | "gold"
    align: "right" | "center"
    gapBefore: number
    lineH: number
  }
  type Block = ColLine & {
    ornament?: boolean // diamond divider instead of text
    keepWithNext?: boolean // heading lines that must not orphan at a page foot
    attachment?: string // note line linking to an embedded file
    photo?: { img: HTMLImageElement; w: number; h: number } // painted picture, lineH includes frame padding
    // Fal layout: ghazal in the right column, interpretation in the
    // left, side by side under the «فال حافظ» heading. lineH carries
    // the taller column's height for pagination.
    columns?: { right: ColLine[]; left: ColLine[] }
  }
  type Part = { letter: PdfLetter; blocks: Block[]; continued: boolean; first: boolean }
  const parts: Part[] = []
  const bodyTop = 470 // first page, below guest + kind
  const contTop = 430 // continuation pages, below guest (ادامه)
  const bodyBottom = H - 155

  // Attached photos are decoded up front so pagination knows their
  // painted size; a photo that fails to decode is simply left out.
  const photos = new Map<PdfLetter, HTMLImageElement>()
  for (const letter of letters)
    if (letter.photo) {
      const img = await loadPhoto(letter.photo)
      if (img && img.naturalWidth > 0) photos.set(letter, img)
    }

  for (const letter of letters) {
    const blocks: Block[] = []
    measure.font = font(400, 38)
    for (const line of letter.text.trim() ? wrap(measure, letter.text.trim(), textW) : [])
      blocks.push({ text: line, size: 38, weight: 400, color: "ink", align: "right", gapBefore: 0, lineH: 64 })
    const photo = photos.get(letter)
    if (photo) {
      // Fit the text column, cap the height so letter + photo + fal
      // still share a page in the common case; frame padding included.
      const maxH = 640
      const scale = Math.min(textW / photo.naturalWidth, maxH / photo.naturalHeight, 1.6)
      const w = Math.round(photo.naturalWidth * scale)
      const h = Math.round(photo.naturalHeight * scale)
      blocks.push({ text: "", size: 0, weight: 400, color: "ink", align: "center", gapBefore: 30, lineH: h + 28, photo: { img: photo, w, h } })
    }
    letter.notes.forEach((note, i) => {
      const linked = typeof note !== "string"
      blocks.push({
        text: linked ? note.text : note, size: 28, weight: linked ? 700 : 400,
        color: linked ? "gold" : "muted", align: "right",
        gapBefore: i === 0 ? 26 : 6, lineH: 44,
        attachment: linked ? note.attachment : undefined,
      })
    })
    if (letter.fal) {
      const fal = letter.fal
      blocks.push({ text: "", size: 0, weight: 400, color: "gold", align: "center", gapBefore: 34, lineH: 28, ornament: true, keepWithNext: true })
      blocks.push({ text: "فال حافظ", size: 32, weight: 700, color: "gold", align: "center", gapBefore: 14, lineH: 46, keepWithNext: true })
      if (fal.title)
        blocks.push({ text: "حافظ، " + fal.title + "، از گنجور", size: 24, weight: 400, color: "muted", align: "center", gapBefore: 4, lineH: 36, keepWithNext: true })
      // Compact two-column fal: smaller ghazal on the right, its
      // interpretation beside it on the left, so letter + fal +
      // tafsir usually share one page instead of stacking full-width.
      const colGap = 56
      const colW = (textW - colGap) / 2
      const right: ColLine[] = []
      measure.font = font(400, 25)
      fal.couplets.forEach(([a, b], i) => {
        for (const hemistich of [a, b])
          for (const line of wrap(measure, hemistich, colW))
            right.push({ text: line, size: 25, weight: 400, color: "ink", align: "center", gapBefore: i > 0 && hemistich === a ? 10 : 0, lineH: 40 })
      })
      const left: ColLine[] = []
      if (fal.summary?.trim()) {
        left.push({ text: "تفسیر", size: 24, weight: 700, color: "gold", align: "right", gapBefore: 0, lineH: 38 })
        measure.font = font(400, 24)
        for (const line of wrap(measure, fal.summary.trim(), colW))
          left.push({ text: line, size: 24, weight: 400, color: "muted", align: "right", gapBefore: 0, lineH: 40 })
      }
      if (!left.length) {
        // No interpretation: the ghazal alone, centred and a touch
        // larger, no empty column beside it.
        right.forEach((line, i) =>
          blocks.push({ ...line, size: 32, lineH: 54, gapBefore: i === 0 ? 34 : line.gapBefore ? 24 : 0 }))
      } else {
        // Chunk both columns into page-sized segments; a long
        // interpretation flows to the next page beside the rest of
        // the ghazal (or alone once the ghazal runs out).
        const budget = bodyBottom - bodyTop
        const height = (lines: ColLine[]) => lines.reduce((n, l) => n + l.gapBefore + l.lineH, 0)
        let ri = 0, li = 0, firstSeg = true
        while (ri < right.length || li < left.length) {
          const segR: ColLine[] = [], segL: ColLine[] = []
          while (ri < right.length && height(segR) + right[ri].gapBefore + right[ri].lineH <= budget) segR.push(right[ri++])
          while (li < left.length && height(segL) + left[li].gapBefore + left[li].lineH <= budget) segL.push(left[li++])
          if (!segR.length && !segL.length) break // unreachable: budget fits many lines
          blocks.push({
            text: "", size: 0, weight: 400, color: "ink", align: "center",
            gapBefore: firstSeg ? 16 : 0,
            lineH: Math.max(height(segR), height(segL)),
            columns: { right: segR, left: segL },
          })
          firstSeg = false
        }
      }
    }

    let pageBlocks: Block[] = []
    let y = bodyTop
    let first = true
    const flush = () => {
      parts.push({ letter, blocks: pageBlocks, continued: !first, first })
      pageBlocks = []
      first = false
      y = contTop
    }
    for (const block of blocks) {
      const need = block.gapBefore + block.lineH
      if (y + need > bodyBottom && pageBlocks.length) {
        // Carry trailing heading lines (fal ornament/title/source)
        // over with the block they introduce instead of orphaning
        // them at the foot of the page.
        const carry: Block[] = []
        while (pageBlocks.length > 1 && pageBlocks[pageBlocks.length - 1].keepWithNext)
          carry.unshift(pageBlocks.pop()!)
        flush()
        pageBlocks.push(...carry)
        y += carry.reduce((n, b) => n + b.gapBefore + b.lineH, 0)
      }
      pageBlocks.push(block)
      y += need
    }
    flush()
  }
  if (!parts.length) parts.push({ letter: { guest: "", kind: "", text: "", notes: [] }, blocks: [], continued: false, first: true })

  const links: PdfLink[] = []
  const paint = (index: number, canvas: HTMLCanvasElement, scale = SCALE) => {
    const page = index + 1
    canvas.width = Math.round(W * scale)
    canvas.height = Math.round(H * scale)
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    paintFrame(ctx, pal)
    ctx.direction = "rtl"
    // Header: small logo and site name, one hairline.
    if (logo) ctx.drawImage(logo, W - marginX - 44, 78, 44, 44)
    ctx.textAlign = "right"
    ctx.fillStyle = pal.gold
    ctx.font = font(700, 30)
    ctx.fillText("سفره‌مو بچین", W - marginX - 58, 111)
    ctx.strokeStyle = pal.hair
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(marginX, 152)
    ctx.lineTo(W - marginX, 152)
    ctx.stroke()
    // Footer: site and page number, muted.
    ctx.font = font(400, 24)
    ctx.fillStyle = pal.muted
    ctx.textAlign = "left"
    ctx.direction = "ltr"
    ctx.fillText("decomysofreh.ir", marginX, H - 84)
    ctx.direction = "rtl"
    ctx.textAlign = "right"
    ctx.fillText(faNum(page), W - marginX, H - 84)

    // Cover: logo, title, count and date. Nothing else.
    if (index === 0) {
      ctx.textAlign = "center"
      diamond(ctx, W / 2, 452, 13, pal.gold)
      diamond(ctx, W / 2, 452, 6, pal.red)
      diamond(ctx, W / 2 - 56, 452, 7, pal.diamondSoft)
      diamond(ctx, W / 2 + 56, 452, 7, pal.diamondSoft)
      if (logo) ctx.drawImage(logo, W / 2 - 80, 500, 160, 160)
      ctx.fillStyle = pal.ink
      ctx.font = font(700, 56)
      const titleLines = wrap(ctx, `نامه‌های سفرهٔ ${sofrehName}`, W - 300)
      titleLines.forEach((line, i) => ctx.fillText(line, W / 2, 790 + i * 84))
      ctx.font = font(400, 32)
      ctx.fillStyle = pal.muted
      const metaY = 790 + titleLines.length * 84 + 30
      ctx.fillText(`${faNum(letters.length)} نامه · ${date}`, W / 2, metaY)
      diamond(ctx, W / 2, metaY + 64, 9, pal.gold)
      diamond(ctx, W / 2, metaY + 64, 4, pal.red)
      return
    }

    const part = parts[index - 1]
    let y = 300
    if (part.letter.guest) {
      ctx.textAlign = "right"
      ctx.fillStyle = pal.ink
      ctx.font = font(700, 46)
      ctx.fillText(part.continued ? `${part.letter.guest} (ادامه)` : part.letter.guest, W - marginX, y)
      y += 58
      if (part.first && part.letter.kind) {
        ctx.font = font(400, 28)
        ctx.fillStyle = pal.gold
        ctx.fillText(part.letter.kind, W - marginX, y)
        y += 30
      }
      y += 46
    }
    // Blocks were paginated against bodyTop/contTop; replay the same
    // cursor so painted baselines match the pagination math.
    let cursor = part.first ? bodyTop : contTop
    for (const block of part.blocks) {
      cursor += block.gapBefore
      if (block.ornament) {
        diamond(ctx, W / 2, cursor + 12, 9, pal.gold)
        diamond(ctx, W / 2, cursor + 12, 4, pal.red)
        diamond(ctx, W / 2 - 44, cursor + 12, 5, pal.diamondSoft)
        diamond(ctx, W / 2 + 44, cursor + 12, 5, pal.diamondSoft)
      } else if (block.columns) {
        const colGap = 56
        const colW = (textW - colGap) / 2
        // Hairline divider between ghazal (right) and tafsir (left).
        ctx.strokeStyle = pal.hair
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(W / 2, cursor + 6)
        ctx.lineTo(W / 2, cursor + block.lineH - 6)
        ctx.stroke()
        const paintCol = (lines: ColLine[], rightEdge: number, center: number) => {
          let cy = cursor
          for (const line of lines) {
            cy += line.gapBefore
            if (line.text) {
              ctx.font = font(line.weight, line.size)
              ctx.fillStyle = pal[line.color]
              ctx.textAlign = line.align
              ctx.fillText(line.text, line.align === "center" ? center : rightEdge, cy + line.size)
            }
            cy += line.lineH
          }
        }
        paintCol(block.columns.right, W - marginX, marginX + colW + colGap + colW / 2)
        paintCol(block.columns.left, marginX + colW, marginX + colW / 2)
      } else if (block.photo) {
        // Themed frame: soft gold mat + hairline, picture centred.
        const { img, w, h } = block.photo
        const x = (W - w) / 2
        ctx.fillStyle = pal.frameSoft
        ctx.fillRect(x - 14, cursor, w + 28, h + 28)
        ctx.strokeStyle = pal.frame
        ctx.lineWidth = 2
        ctx.strokeRect(x - 14, cursor, w + 28, h + 28)
        ctx.drawImage(img, x, cursor + 14, w, h)
        diamond(ctx, x - 14, cursor, 7, pal.gold)
        diamond(ctx, x + w + 14, cursor, 7, pal.gold)
        diamond(ctx, x - 14, cursor + h + 28, 7, pal.gold)
        diamond(ctx, x + w + 14, cursor + h + 28, 7, pal.gold)
      } else if (block.text) {
        ctx.font = font(block.weight, block.size)
        ctx.fillStyle = pal[block.color]
        ctx.textAlign = block.align
        ctx.fillText(block.text, block.align === "center" ? W / 2 : W - marginX, cursor + block.size)
        if (block.attachment) {
          const tw = ctx.measureText(block.text).width
          const x1 = W - marginX - tw
          // Gold underline signals the note is clickable in the PDF.
          ctx.strokeStyle = pal.hair
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.moveTo(x1, cursor + block.size + 10)
          ctx.lineTo(W - marginX, cursor + block.size + 10)
          ctx.stroke()
          if (!links.some((l) => l.page === index && l.attachment === block.attachment))
            links.push({ page: index, x: x1, y: cursor, w: tw, h: block.lineH, attachment: block.attachment })
        }
      }
      cursor += block.lineH
    }
  }

  return { total: parts.length + 1, links, paint }
}

export async function renderLetterPages(sofrehName: string, letters: PdfLetter[], theme: PdfTheme = "dark"): Promise<HTMLCanvasElement[]> {
  const painter = await createPainter(sofrehName, letters, theme)
  return Array.from({ length: painter.total }, (_, i) => {
    const canvas = document.createElement("canvas")
    painter.paint(i, canvas)
    return canvas
  })
}

type PageImage = {
  data: Uint8Array
  filter: "DCTDecode" | "FlateDecode"
  colorSpace: "DeviceRGB" | "DeviceGray"
  width: number
  height: number
}

async function encodePage(canvas: HTMLCanvasElement): Promise<PageImage> {
  // Every page is colour now (dark themed background, gold frame), so
  // pages encode as JPEG. The flat dark background compresses well;
  // 0.82 keeps cream text crisp without ballooning the file.
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82))
  if (!blob) throw new Error("page render failed")
  return { data: new Uint8Array(await blob.arrayBuffer()), filter: "DCTDecode", colorSpace: "DeviceRGB", width: canvas.width, height: canvas.height }
}

// --- MD5 + RC4 (PDF standard security handler needs both; WebCrypto
// has neither) ---
const S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
]
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296))

function md5(input: Uint8Array): Uint8Array {
  const origLen = input.length
  const padded = new Uint8Array(((origLen + 9 + 63) >> 6) << 6)
  padded.set(input)
  padded[origLen] = 0x80
  const dv = new DataView(padded.buffer)
  dv.setUint32(padded.length - 8, (origLen << 3) >>> 0, true)
  dv.setUint32(padded.length - 4, Math.floor(origLen / 536870912), true)
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476
  const rot = (x: number, c: number) => (x << c) | (x >>> (32 - c))
  for (let off = 0; off < padded.length; off += 64) {
    const M = Array.from({ length: 16 }, (_, i) => dv.getUint32(off + i * 4, true))
    let [A, B, C, D] = [a0, b0, c0, d0]
    for (let i = 0; i < 64; i++) {
      let F: number, g: number
      if (i < 16) { F = (B & C) | (~B & D); g = i }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16 }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16 }
      else { F = C ^ (B | ~D); g = (7 * i) % 16 }
      F = (F + A + K[i] + M[g]) | 0
      A = D; D = C; C = B
      B = (B + rot(F, S[i])) | 0
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0
  }
  const out = new Uint8Array(16)
  const odv = new DataView(out.buffer)
  ;[a0, b0, c0, d0].forEach((v, i) => odv.setUint32(i * 4, v >>> 0, true))
  return out
}

function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const s = new Uint8Array(256)
  for (let i = 0; i < 256; i++) s[i] = i
  let j = 0
  for (let i = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255
    const t = s[i]; s[i] = s[j]; s[j] = t
  }
  const out = new Uint8Array(data.length)
  let a = 0, b = 0
  for (let n = 0; n < data.length; n++) {
    a = (a + 1) & 255
    b = (b + s[a]) & 255
    const t = s[a]; s[a] = s[b]; s[b] = t
    out[n] = data[n] ^ s[(s[a] + s[b]) & 255]
  }
  return out
}

const PADDING = new Uint8Array([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9,
  0xfe, 0x64, 0x53, 0x69, 0x7a,
])
const padPw = (pw: Uint8Array) => {
  const out = new Uint8Array(32)
  out.set(pw.slice(0, 32))
  if (pw.length < 32) out.set(PADDING.slice(0, 32 - pw.length), pw.length)
  return out
}
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
const le32 = (n: number) => new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255])

// R3: owner entry O, user entry U, and the file encryption key.
function securityEntries(userPw: string, ownerPw: string, fileId: Uint8Array, permissions: number) {
  const enc = new TextEncoder()
  // O: RC4 of padded user password under a key from the owner password,
  // 20 rounds with the key bytes XORed by the round number.
  let digest: Uint8Array = md5(padPw(enc.encode(ownerPw)))
  for (let i = 0; i < 50; i++) digest = md5(digest)
  let O: Uint8Array = padPw(enc.encode(userPw))
  for (let i = 0; i <= 19; i++) O = rc4(digest.map((b) => b ^ i), O)
  // Encryption key.
  let keyInput = concat(padPw(enc.encode(userPw)), O, le32(permissions), fileId)
  let key: Uint8Array = md5(keyInput)
  for (let i = 0; i < 50; i++) key = md5(key)
  // U: RC4 of MD5(padding + fileId), 20 rounds, then 16 pad bytes.
  let U: Uint8Array = md5(concat(PADDING, fileId))
  for (let i = 0; i <= 19; i++) U = rc4(key.map((b) => b ^ i), U)
  U = concat(U, new Uint8Array(16))
  return { O, U, key }
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")

const utf16be = (s: string) => {
  const out = new Uint8Array(2 + s.length * 2)
  out[0] = 0xfe
  out[1] = 0xff
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    out[2 + i * 2] = c >> 8
    out[3 + i * 2] = c & 255
  }
  return out
}
const mimeName = (mime: string) => "/" + (mime || "application/octet-stream").replace(/[^A-Za-z0-9!#$&^_.+-]/g, (c) => "#" + c.charCodeAt(0).toString(16).padStart(2, "0"))

// Write a PDF whose pages are the given page images, encrypted
// only when a password is given. Media attachments ride inside the
// file; note lines that point at one get a FileAttachment
// annotation over the note text, so clicking the note opens the
// file in readers that support it (Acrobat, Firefox). A GoToE link
// was tried first: by spec it only jumps into an embedded PDF, so
// for an MP3 Chrome treated the destination as page 0 of this
// document and jumped back to page 1. Chrome's viewer has no
// embedded-file support at all, so there the note is inert text
// pointing at the attachments panel of a real reader.
export function buildPdf(images: PageImage[], password: string | null, attachments: PdfAttachment[] = [], links: PdfLink[] = []): Blob {
  const permissions = -4
  const fileId = crypto.getRandomValues(new Uint8Array(16))
  const security = password
    ? securityEntries(password, hex(crypto.getRandomValues(new Uint8Array(16)) as Uint8Array), fileId, permissions)
    : null
  const objectKey = (num: number) => {
    const ext = concat(security!.key, new Uint8Array([num & 255, (num >> 8) & 255, (num >> 16) & 255, 0, 0]))
    return md5(ext).slice(0, Math.min(security!.key.length + 5, 16))
  }
  const maybeEncrypt = (num: number, data: Uint8Array) => security ? rc4(objectKey(num), data) : data

  const enc = new TextEncoder()
  const chunks: Uint8Array[] = []
  let length = 0
  const offsets: number[] = []
  const push = (data: Uint8Array | string) => {
    const bytes = typeof data === "string" ? enc.encode(data) : data
    chunks.push(bytes)
    length += bytes.length
  }
  const obj = (num: number, body: string, stream?: Uint8Array) => {
    offsets[num] = length
    push(`${num} 0 obj\n${body}\n`)
    if (stream) {
      push("stream\n")
      push(maybeEncrypt(num, stream))
      push("\nendstream\n")
    }
    push("endobj\n")
  }

  const n = images.length
  // Attachment names must be unique in the name tree; guest-based
  // names can repeat, so later duplicates gain a numeric suffix.
  const seen = new Map<string, number>()
  const files = attachments.map((a) => {
    const count = (seen.get(a.name) ?? 0) + 1
    seen.set(a.name, count)
    const name = count === 1 ? a.name : a.name.replace(/(\.[^.]+)?$/, `-${count}$1`)
    return { ...a, name }
  })
  const fileByName = new Map(files.map((f, i) => [f.name, i]))
  // Links recorded against the original (pre-dedupe) names resolve
  // to the first file carrying that name.
  const pageLinks = links.filter((l) => l.page >= 0 && l.page < n && fileByName.has(l.attachment))
  // 1 catalog, 2 pages, then per page: page, content, image. Then
  // per note a FileAttachment annotation plus its (transparent)
  // appearance stream, an embedded-file stream and a filespec per
  // attachment, info, and the encrypt object.
  const annotBase = 3 + n * 3
  const fileBase = annotBase + pageLinks.length * 2
  const infoNum = fileBase + files.length * 2
  const encryptNum = infoNum + 1
  const lastNum = security ? encryptNum : infoNum
  const filespecNum = (i: number) => fileBase + i * 2 + 1
  // Strings in an encrypted PDF are encrypted with their object's
  // key, same as streams; hex form keeps Persian names intact.
  const pdfString = (num: number, s: string) => `<${hex(maybeEncrypt(num, utf16be(s)))}>`
  const annotsByPage = new Map<number, number[]>()
  pageLinks.forEach((link, i) => {
    const list = annotsByPage.get(link.page) ?? []
    list.push(annotBase + i * 2)
    annotsByPage.set(link.page, list)
  })
  push("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
  // Files with a note annotation are reachable through it (and
  // listed once by readers); putting them in the name tree too
  // made readers list every file twice. Only unlinked files go
  // in the EmbeddedFiles name tree.
  const linkedIdx = new Set(pageLinks.map((l) => fileByName.get(l.attachment)!))
  const treeFiles = files.filter((_, i) => !linkedIdx.has(i))
  const names = treeFiles.length
    ? ` /Names << /EmbeddedFiles << /Names [${[...treeFiles].sort((a, b) => (a.name < b.name ? -1 : 1)).map((f) => `${pdfString(1, f.name)} ${filespecNum(fileByName.get(f.name)!)} 0 R`).join(" ")}] >> >>`
    : ""
  // Open with the attachments panel showing when there are files,
  // so they are discoverable even where the note is not clickable.
  obj(1, `<< /Type /Catalog /Pages 2 0 R${files.length ? " /PageMode /UseAttachments" : ""}${names} >>`)
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`)
  images.forEach((image, i) => {
    const pageNum = 3 + i * 3
    const annots = annotsByPage.get(i)
    obj(pageNum, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im ${pageNum + 2} 0 R >> >> /Contents ${pageNum + 1} 0 R${annots ? ` /Annots [${annots.map((a) => `${a} 0 R`).join(" ")}]` : ""} >>`)
    const content = enc.encode("q 595 0 0 842 0 0 cm /Im Do Q")
    obj(pageNum + 1, `<< /Length ${content.length} >>`, content)
    obj(pageNum + 2, `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /${image.colorSpace} /BitsPerComponent 8 /Filter /${image.filter} /Length ${image.data.length} >>`, image.data)
  })
  // Canvas is 1240x1754 top-left; the page is 595x842pt bottom-left.
  const sx = 595 / W, sy = 842 / H
  const rect = (x: number, y: number, w: number, h: number) =>
    `[${(x * sx).toFixed(1)} ${(842 - (y + h) * sy).toFixed(1)} ${((x + w) * sx).toFixed(1)} ${(842 - y * sy).toFixed(1)}]`
  pageLinks.forEach((link, i) => {
    const spec = filespecNum(fileByName.get(link.attachment)!)
    const annotNum = annotBase + i * 2
    const apNum = annotNum + 1
    // Empty appearance stream: the gold note text painted on the
    // page is the visible affordance, not a paperclip icon drawn
    // over it. /F 4 keeps the annotation out of printouts.
    obj(annotNum, `<< /Type /Annot /Subtype /FileAttachment /Rect ${rect(link.x, link.y, link.w, link.h)} /FS ${spec} 0 R /Name /Paperclip /Contents ${pdfString(annotNum, link.attachment)} /F 4 /AP << /N ${apNum} 0 R >> >>`)
    obj(apNum, `<< /Type /XObject /Subtype /Form /BBox [0 0 ${(link.w * sx).toFixed(1)} ${(link.h * sy).toFixed(1)}] /Length 0 >>`, new Uint8Array(0))
  })
  files.forEach((file, i) => {
    const efNum = fileBase + i * 2
    obj(efNum, `<< /Type /EmbeddedFile /Subtype ${mimeName(file.mime)} /Params << /Size ${file.data.length} >> /Length ${file.data.length} >>`, file.data)
    obj(filespecNum(i), `<< /Type /Filespec /F ${pdfString(filespecNum(i), file.name)} /UF ${pdfString(filespecNum(i), file.name)}${file.desc ? ` /Desc ${pdfString(filespecNum(i), file.desc)}` : ""} /AFRelationship /Supplement /EF << /F ${efNum} 0 R /UF ${efNum} 0 R >> >>`)
  })
  const title = maybeEncrypt(infoNum, enc.encode("DecoMySofreh letters"))
  const producer = maybeEncrypt(infoNum, enc.encode("DecoMySofreh"))
  obj(infoNum, `<< /Title <${hex(title)}> /Producer <${hex(producer)}> >>`)
  if (security) obj(encryptNum, `<< /Filter /Standard /V 2 /R 3 /Length 128 /P ${permissions} /O <${hex(security.O)}> /U <${hex(security.U)}> >>`)

  const xrefAt = length
  const count = lastNum + 1
  push(`xref\n0 ${count}\n0000000000 65535 f \n`)
  for (let i = 1; i < count; i++) push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`)
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info ${infoNum} 0 R${security ? ` /Encrypt ${encryptNum} 0 R` : ""} /ID [<${hex(fileId)}><${hex(fileId)}>] >>\nstartxref\n${xrefAt}\n%%EOF\n`)
  return new Blob(chunks as BlobPart[], { type: "application/pdf" })
}

export async function exportLettersPdf(
  sofrehName: string,
  letters: PdfLetter[],
  password: string | null,
  onProgress?: (done: number, total: number) => void,
  theme: PdfTheme = "dark",
): Promise<Blob> {
  const painter = await createPainter(sofrehName, letters, theme)
  const images: PageImage[] = []
  // One reused canvas, encoded page by page. Painting every page
  // first kept hundreds of full-page bitmaps alive at once (about
  // 2.5GB for 296 pages), which froze or killed the tab on a phone.
  const scale = painter.total > 160 ? SCALE_MANY_PAGES : SCALE
  const canvas = document.createElement("canvas")
  for (let i = 0; i < painter.total; i++) {
    painter.paint(i, canvas, scale)
    images.push(await encodePage(canvas))
    onProgress?.(i + 1, painter.total)
    // Let the progress label and spinner paint between pages.
    if (i % 2 === 1) await new Promise((r) => setTimeout(r, 0))
  }
  canvas.width = 0
  canvas.height = 0
  const attachments = letters.flatMap((letter) => letter.attachments ?? [])
  return buildPdf(images, password, attachments, painter.links)
}
