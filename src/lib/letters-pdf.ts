// Client-side PDF export of the owner's letters.
//
// Everything happens in the owner's browser after the letters are
// decrypted there: pages are painted on a canvas (so Persian shaping
// and RTL are exactly what the browser does), embedded as JPEGs, and
// If the owner opts in, the PDF is written with the standard
// security handler (V2/R3, RC4-128) keyed by their file password;
// otherwise it is a plain PDF. The server never sees the letters,
// the password, or the PDF.

export type PdfLetter = {
  guest: string
  kind: string
  text: string
  notes: string[] // e.g. "پیام صوتی داره" for non-text attachments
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
const INK = "#2b2118"
const MUTED = "#9a8a7a"
const BG = "#ffffff"
const HAIR = "#e8ded2"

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

async function loadLogo(): Promise<HTMLImageElement | null> {
  const { LOGO_MARK_SVG } = await import("@/components/logo")
  const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(LOGO_MARK_SVG.replaceAll('stroke="#f3e5c8"', 'stroke="#c9973f"'))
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

type Painter = { total: number; paint: (index: number, canvas: HTMLCanvasElement, scale?: number) => void }

async function createPainter(sofrehName: string, letters: PdfLetter[]): Promise<Painter> {
  await loadGandom()
  const logo = await loadLogo()
  const font = (weight: number, size: number) => `${weight} ${size}px Gandom, Vazirmatn, system-ui, sans-serif`
  const marginX = 96
  const textW = W - marginX * 2
  const lineH = 64
  const date = new Date().toLocaleDateString("fa-IR", { day: "numeric", month: "long", year: "numeric" })

  const measure = document.createElement("canvas").getContext("2d")!
  measure.font = font(400, 38)

  // One letter per page; a very long letter continues on the next page.
  type Part = { letter: PdfLetter; lines: string[]; continued: boolean; first: boolean }
  const parts: Part[] = []
  const linesPerPage = 17
  for (const letter of letters) {
    const lines = letter.text.trim() ? wrap(measure, letter.text.trim(), textW) : []
    if (!lines.length) {
      parts.push({ letter, lines: [], continued: false, first: true })
      continue
    }
    for (let i = 0; i < lines.length; i += linesPerPage) {
      parts.push({ letter, lines: lines.slice(i, i + linesPerPage), continued: i > 0, first: i === 0 })
    }
  }
  if (!parts.length) parts.push({ letter: { guest: "", kind: "", text: "", notes: [] }, lines: [], continued: false, first: true })

  const paint = (index: number, canvas: HTMLCanvasElement, scale = SCALE) => {
    const page = index + 1
    canvas.width = Math.round(W * scale)
    canvas.height = Math.round(H * scale)
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.fillStyle = BG
    ctx.fillRect(0, 0, W, H)
    ctx.direction = "rtl"
    // Header: small logo and site name, one hairline.
    if (logo) ctx.drawImage(logo, W - marginX - 44, 64, 44, 44)
    ctx.textAlign = "right"
    ctx.fillStyle = INK
    ctx.font = font(700, 30)
    ctx.fillText("سفره‌مو بچین", W - marginX - 58, 97)
    ctx.strokeStyle = HAIR
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(marginX, 140)
    ctx.lineTo(W - marginX, 140)
    ctx.stroke()
    // Footer: site and page number, muted.
    ctx.font = font(400, 24)
    ctx.fillStyle = MUTED
    ctx.textAlign = "left"
    ctx.direction = "ltr"
    ctx.fillText("decomysofreh.ir", marginX, H - 72)
    ctx.direction = "rtl"
    ctx.textAlign = "right"
    ctx.fillText(faNum(page), W - marginX, H - 72)

    // Cover: logo, title, count and date. Nothing else.
    if (index === 0) {
      ctx.textAlign = "center"
      if (logo) ctx.drawImage(logo, W / 2 - 80, 520, 160, 160)
      ctx.fillStyle = INK
      ctx.font = font(700, 56)
      const titleLines = wrap(ctx, `نامه‌های سفرهٔ ${sofrehName}`, W - 300)
      titleLines.forEach((line, i) => ctx.fillText(line, W / 2, 800 + i * 84))
      ctx.font = font(400, 32)
      ctx.fillStyle = MUTED
      ctx.fillText(`${faNum(letters.length)} نامه · ${date}`, W / 2, 800 + titleLines.length * 84 + 30)
      return
    }

    const part = parts[index - 1]
    let y = 300
    if (part.letter.guest) {
      ctx.textAlign = "right"
      ctx.fillStyle = INK
      ctx.font = font(700, 46)
      ctx.fillText(part.continued ? `${part.letter.guest} (ادامه)` : part.letter.guest, W - marginX, y)
      y += 58
      if (part.first && part.letter.kind) {
        ctx.font = font(400, 28)
        ctx.fillStyle = MUTED
        ctx.fillText(part.letter.kind, W - marginX, y)
        y += 30
      }
      y += 46
    }
    ctx.fillStyle = INK
    ctx.font = font(400, 38)
    ctx.textAlign = "right"
    part.lines.forEach((line, j) => ctx.fillText(line, W - marginX, y + j * lineH))
    if (part.first && part.letter.notes.length) {
      ctx.font = font(400, 28)
      ctx.fillStyle = MUTED
      ctx.fillText(part.letter.notes.join(" · "), W - marginX, y + part.lines.length * lineH + 44)
    }
  }

  return { total: parts.length + 1, paint }
}

export async function renderLetterPages(sofrehName: string, letters: PdfLetter[]): Promise<HTMLCanvasElement[]> {
  const painter = await createPainter(sofrehName, letters)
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

async function encodePage(canvas: HTMLCanvasElement, colour: boolean): Promise<PageImage> {
  const CompressionStreamCtor = (globalThis as { CompressionStream?: typeof CompressionStream }).CompressionStream
  if (!colour && CompressionStreamCtor) {
    // A letter page is ink on white: grayscale + deflate is several
    // times smaller than a colour JPEG of the same page, which is
    // what made a 296-page export come out at 51MB.
    try {
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!
      const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      const gray = new Uint8Array(canvas.width * canvas.height)
      // The green channel is close enough to luminance for ink,
      // muted text and the gold logo, and far cheaper to extract.
      for (let i = 1, j = 0; i < rgba.length; i += 4, j++) gray[j] = rgba[i]
      const stream = new Blob([gray as BlobPart]).stream().pipeThrough(new CompressionStreamCtor("deflate"))
      const data = new Uint8Array(await new Response(stream).arrayBuffer())
      return { data, filter: "FlateDecode", colorSpace: "DeviceGray", width: canvas.width, height: canvas.height }
    } catch {
      // Fall through to JPEG below.
    }
  }
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", colour ? 0.85 : 0.75))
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

// Write a PDF whose pages are the given page images, encrypted
// only when a password is given.
export function buildPdf(images: PageImage[], password: string | null): Blob {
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
  // 1 catalog, 2 pages, then per page: page, content, image. Last: info,
  // plus the encrypt object when a password was chosen.
  const infoNum = 3 + n * 3
  const encryptNum = infoNum + 1
  const lastNum = security ? encryptNum : infoNum
  push("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>")
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`)
  images.forEach((image, i) => {
    const pageNum = 3 + i * 3
    obj(pageNum, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im ${pageNum + 2} 0 R >> >> /Contents ${pageNum + 1} 0 R >>`)
    const content = enc.encode("q 595 0 0 842 0 0 cm /Im Do Q")
    obj(pageNum + 1, `<< /Length ${content.length} >>`, content)
    obj(pageNum + 2, `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /${image.colorSpace} /BitsPerComponent 8 /Filter /${image.filter} /Length ${image.data.length} >>`, image.data)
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
): Promise<Blob> {
  const painter = await createPainter(sofrehName, letters)
  const images: PageImage[] = []
  // One reused canvas, encoded page by page. Painting every page
  // first kept hundreds of full-page bitmaps alive at once (about
  // 2.5GB for 296 pages), which froze or killed the tab on a phone.
  const scale = painter.total > 160 ? SCALE_MANY_PAGES : SCALE
  const canvas = document.createElement("canvas")
  for (let i = 0; i < painter.total; i++) {
    painter.paint(i, canvas, scale)
    images.push(await encodePage(canvas, i === 0))
    onProgress?.(i + 1, painter.total)
    // Let the progress label and spinner paint between pages.
    if (i % 2 === 1) await new Promise((r) => setTimeout(r, 0))
  }
  canvas.width = 0
  canvas.height = 0
  return buildPdf(images, password)
}
