// Client-side encrypted PDF export of the owner's letters.
//
// Everything happens in the owner's browser after the letters are
// decrypted there: pages are painted on a canvas (so Persian shaping
// and RTL are exactly what the browser does), embedded as JPEGs, and
// the PDF is written with the standard security handler (V2/R3,
// RC4-128) keyed by a password the owner picks for the file. The
// server never sees the letters, the password, or the PDF.

export type PdfLetter = {
  guest: string
  kind: string
  text: string
  notes: string[] // e.g. "پیام صوتی داره" for non-text attachments
}

const W = 1240
const H = 1754
const GOLD = "#b9822e"
const GOLD_LIGHT = "#e0aa4e"
const BURGUNDY = "#7e1620"
const INK = "#33231a"
const MUTED = "#8a7663"
const BG = "#ffffff"
const HAIR = "rgba(185,130,46,.45)"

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

type Block = { letter: PdfLetter; lines: string[]; height: number }

export async function renderLetterPages(sofrehName: string, letters: PdfLetter[]): Promise<HTMLCanvasElement[]> {
  await Promise.all([400, 600, 700, 800].map((w) => document.fonts.load(`${w} 36px Vazirmatn`).catch(() => null)))
  const logo = await loadLogo()
  const font = (weight: number, size: number) => `${weight} ${size}px Vazirmatn, system-ui, sans-serif`

  const marginX = 84
  const textW = W - marginX * 2
  const lineH = 60
  const headH = 112
  const measure = document.createElement("canvas").getContext("2d")!
  measure.font = font(400, 37)
  const blockHeight = (lines: number, notes: number) => headH + lines * lineH + (notes ? 58 : 0) + 30
  const blocks: Block[] = letters.map((letter) => {
    const lines = letter.text.trim() ? wrap(measure, letter.text.trim(), textW) : []
    return { letter, lines, height: blockHeight(lines.length, letter.notes.length) }
  })

  // Paginate: cover first, then letters flowing down each page.
  const top = 208
  const bottom = H - 150
  const gap = 44
  const pageBlocks: Block[][] = []
  let cur: Block[] = []
  let y = top
  for (const b of blocks) {
    if (b.height > bottom - top) {
      let rest = [...b.lines]
      let first = true
      while (rest.length) {
        const room = Math.max(1, Math.floor((bottom - top - headH - 30) / lineH))
        const part = rest.slice(0, room)
        rest = rest.slice(room)
        const partBlock: Block = {
          letter: first ? b.letter : { ...b.letter, guest: b.letter.guest + " (ادامه)", notes: [] },
          lines: part,
          height: blockHeight(part.length, first ? b.letter.notes.length : 0),
        }
        if (cur.length) pageBlocks.push(cur)
        pageBlocks.push([partBlock])
        cur = []
        first = false
      }
      y = top
      continue
    }
    if (y + b.height > bottom && cur.length) {
      pageBlocks.push(cur)
      cur = []
      y = top
    }
    cur.push(b)
    y += b.height + gap
  }
  if (cur.length || !pageBlocks.length) pageBlocks.push(cur)

  const total = pageBlocks.length + 1
  const pages: HTMLCanvasElement[] = []

  const diamond = (ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, fill: string) => {
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.moveTo(cx, cy - r)
    ctx.lineTo(cx + r, cy)
    ctx.lineTo(cx, cy + r)
    ctx.lineTo(cx - r, cy)
    ctx.closePath()
    ctx.fill()
  }
  // A hairline with a small diamond at its centre, like a carpet motif.
  const ornament = (ctx: CanvasRenderingContext2D, cx: number, cy: number, half: number) => {
    ctx.strokeStyle = HAIR
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(cx - half, cy)
    ctx.lineTo(cx - 26, cy)
    ctx.moveTo(cx + 26, cy)
    ctx.lineTo(cx + half, cy)
    ctx.stroke()
    diamond(ctx, cx, cy, 11, BURGUNDY)
    diamond(ctx, cx - half - 4, cy, 6, GOLD_LIGHT)
    diamond(ctx, cx + half + 4, cy, 6, GOLD_LIGHT)
  }

  const date = new Date().toLocaleDateString("fa-IR", { day: "numeric", month: "long", year: "numeric" })
  const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
  }
  const fitFont = (ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, maxWidth: number) => {
    let s = size
    ctx.font = font(weight, s)
    while (ctx.measureText(text).width > maxWidth && s > 22) {
      s -= 2
      ctx.font = font(weight, s)
    }
    return s
  }
  // Header and footer follow the clean exam-booklet template Hadi picked:
  // a gold logo pill on the right, a burgundy title pill on the left, a
  // thin rule under them, and a footer rule with the page number in a
  // gold box at its centre, the site on the left and the date on the right.
  const header = (ctx: CanvasRenderingContext2D) => {
    // Title pill (left): burgundy shell, white inset, gold side label.
    roundRect(ctx, marginX + 6, 64, 604, 76, 38)
    ctx.fillStyle = GOLD_LIGHT
    ctx.fill()
    roundRect(ctx, marginX, 58, 604, 76, 38)
    ctx.fillStyle = BURGUNDY
    ctx.fill()
    roundRect(ctx, marginX + 202, 67, 390, 58, 29)
    ctx.fillStyle = "#ffffff"
    ctx.fill()
    ctx.textAlign = "center"
    ctx.fillStyle = GOLD_LIGHT
    ctx.font = font(800, 31)
    ctx.fillText("شب یلدا", marginX + 101, 109)
    const title = `نامه‌های سفرهٔ ${sofrehName}`
    fitFont(ctx, title, 700, 34, 356)
    ctx.fillStyle = BURGUNDY
    ctx.fillText(title, marginX + 397, 109)
    // Logo pill (right).
    roundRect(ctx, W - marginX - 396, 58, 396, 76, 38)
    const grad = ctx.createLinearGradient(W - marginX - 396, 58, W - marginX, 134)
    grad.addColorStop(0, "#f6c453")
    grad.addColorStop(1, "#e8a93d")
    ctx.fillStyle = grad
    ctx.fill()
    if (logo) ctx.drawImage(logo, W - marginX - 82, 64, 64, 64)
    ctx.fillStyle = BURGUNDY
    ctx.font = font(800, 40)
    ctx.fillText("سفره‌مو بچین", W - marginX - 238, 112)
    // Thin rules under the header.
    ctx.strokeStyle = BURGUNDY
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(marginX, 158)
    ctx.lineTo(W - marginX, 158)
    ctx.stroke()
    ctx.strokeStyle = GOLD_LIGHT
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(marginX, 165)
    ctx.lineTo(W - marginX, 165)
    ctx.stroke()
  }
  const footer = (ctx: CanvasRenderingContext2D, page: number) => {
    const fy = H - 84
    ctx.strokeStyle = BURGUNDY
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.moveTo(marginX, fy)
    ctx.lineTo(W - marginX, fy)
    ctx.stroke()
    // Site pill (left) and date pill (right) sitting on the rule.
    for (const x of [marginX, W - marginX - 252]) {
      roundRect(ctx, x, fy - 22, 252, 44, 22)
      ctx.fillStyle = BURGUNDY
      ctx.fill()
      ctx.strokeStyle = GOLD_LIGHT
      ctx.lineWidth = 2
      ctx.stroke()
    }
    ctx.textAlign = "center"
    ctx.direction = "ltr"
    ctx.fillStyle = "#ffffff"
    ctx.font = font(600, 25)
    ctx.fillText("decomysofreh.ir", marginX + 126, fy + 9)
    ctx.direction = "rtl"
    ctx.fillStyle = GOLD_LIGHT
    fitFont(ctx, date, 600, 26, 220)
    ctx.fillText(date, W - marginX - 126, fy + 9)
    // Page number in a gold box at the centre of the rule.
    roundRect(ctx, W / 2 - 31, fy - 31, 62, 62, 16)
    ctx.fillStyle = "#f2c14e"
    ctx.fill()
    ctx.fillStyle = BURGUNDY
    ctx.font = font(800, 34)
    ctx.fillText(faNum(page), W / 2, fy + 13)
  }
  const newPage = () => {
    const c = document.createElement("canvas")
    c.width = W
    c.height = H
    const ctx = c.getContext("2d")!
    ctx.fillStyle = BG
    ctx.fillRect(0, 0, W, H)
    ctx.direction = "rtl"
    ctx.textAlign = "center"
    header(ctx)
    return { c, ctx }
  }
  // Cover
  {
    const { c, ctx } = newPage()
    if (logo) ctx.drawImage(logo, W / 2 - 170, 330, 340, 340)
    ctx.fillStyle = BURGUNDY
    ctx.font = font(800, 86)
    ctx.fillText("سفره‌مو بچین", W / 2, 800)
    ornament(ctx, W / 2, 862, 250)
    ctx.fillStyle = INK
    const titleLines = wrap(ctx, `نامه‌های سفرهٔ ${sofrehName}`, W - 260)
    ctx.font = font(700, 58)
    titleLines.forEach((line, i) => ctx.fillText(line, W / 2, 982 + i * 90))
    const afterTitle = 982 + titleLines.length * 90
    ctx.font = font(400, 38)
    ctx.fillStyle = MUTED
    ctx.fillText(`${faNum(letters.length)} نامه · ${date}`, W / 2, afterTitle + 58)
    ctx.font = font(400, 32)
    ctx.fillText("این فایل رمزشده‌ست و فقط با رمزی که خودت گذاشتی باز می‌شه.", W / 2, afterTitle + 148)
    footer(ctx, 1)
    pages.push(c)
  }

  pageBlocks.forEach((blks, pi) => {
    const { c, ctx } = newPage()
    let cy = top
    blks.forEach((b) => {
      // Name bar: burgundy strip, guest on the right, item on the left.
      roundRect(ctx, marginX, cy, textW, 66, 10)
      ctx.fillStyle = BURGUNDY
      ctx.fill()
      diamond(ctx, W - marginX - 38, cy + 33, 10, GOLD_LIGHT)
      ctx.textAlign = "right"
      ctx.fillStyle = "#ffffff"
      fitFont(ctx, b.letter.guest, 800, 40, textW - 360)
      ctx.fillText(b.letter.guest, W - marginX - 66, cy + 47)
      ctx.textAlign = "left"
      ctx.fillStyle = GOLD_LIGHT
      ctx.font = font(600, 30)
      ctx.fillText(b.letter.kind, marginX + 28, cy + 46)
      ctx.textAlign = "right"
      ctx.fillStyle = INK
      ctx.font = font(400, 37)
      b.lines.forEach((line, i) => ctx.fillText(line, W - marginX - 6, cy + headH + 22 + i * lineH))
      if (b.letter.notes.length) {
        const ny = cy + headH + b.lines.length * lineH + 18
        roundRect(ctx, marginX, ny, textW, 56, 10)
        ctx.fillStyle = "#f7ecd7"
        ctx.fill()
        ctx.fillStyle = BURGUNDY
        ctx.font = font(600, 30)
        ctx.fillText(b.letter.notes.join(" · "), W - marginX - 28, ny + 39)
      }
      cy += b.height + gap
    })
    footer(ctx, pi + 2)
    pages.push(c)
  })

  return pages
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
  const s = Array.from({ length: 256 }, (_, i) => i)
  let j = 0
  for (let i = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255
    ;[s[i], s[j]] = [s[j], s[i]]
  }
  const out = new Uint8Array(data.length)
  let a = 0, b = 0
  for (let n = 0; n < data.length; n++) {
    a = (a + 1) & 255
    b = (b + s[a]) & 255
    ;[s[a], s[b]] = [s[b], s[a]]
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

// Write an encrypted PDF whose pages are the given JPEGs.
export function buildEncryptedPdf(jpegs: Uint8Array[], password: string): Blob {
  const permissions = -4
  const fileId = crypto.getRandomValues(new Uint8Array(16))
  const ownerPw = hex(crypto.getRandomValues(new Uint8Array(16)) as Uint8Array)
  const { O, U, key } = securityEntries(password, ownerPw, fileId, permissions)
  const objectKey = (num: number) => {
    const ext = concat(key, new Uint8Array([num & 255, (num >> 8) & 255, (num >> 16) & 255, 0, 0]))
    return md5(ext).slice(0, Math.min(key.length + 5, 16))
  }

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
      push(rc4(objectKey(num), stream))
      push("\nendstream\n")
    }
    push("endobj\n")
  }

  const n = jpegs.length
  // 1 catalog, 2 pages, then per page: page, content, image. Last: info, encrypt.
  const infoNum = 3 + n * 3
  const encryptNum = infoNum + 1
  push("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>")
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`)
  jpegs.forEach((jpeg, i) => {
    const pageNum = 3 + i * 3
    obj(pageNum, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im ${pageNum + 2} 0 R >> >> /Contents ${pageNum + 1} 0 R >>`)
    const content = enc.encode("q 595 0 0 842 0 0 cm /Im Do Q")
    obj(pageNum + 1, `<< /Length ${content.length} >>`, content)
    obj(pageNum + 2, `<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg)
  })
  const title = rc4(objectKey(infoNum), enc.encode("DecoMySofreh letters"))
  const producer = rc4(objectKey(infoNum), enc.encode("DecoMySofreh"))
  obj(infoNum, `<< /Title <${hex(title)}> /Producer <${hex(producer)}> >>`)
  obj(encryptNum, `<< /Filter /Standard /V 2 /R 3 /Length 128 /P ${permissions} /O <${hex(O)}> /U <${hex(U)}> >>`)

  const xrefAt = length
  const count = encryptNum + 1
  push(`xref\n0 ${count}\n0000000000 65535 f \n`)
  for (let i = 1; i < count; i++) push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`)
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info ${infoNum} 0 R /Encrypt ${encryptNum} 0 R /ID [<${hex(fileId)}><${hex(fileId)}>] >>\nstartxref\n${xrefAt}\n%%EOF\n`)
  return new Blob(chunks as BlobPart[], { type: "application/pdf" })
}

export async function exportLettersPdf(sofrehName: string, letters: PdfLetter[], password: string): Promise<Blob> {
  const pages = await renderLetterPages(sofrehName, letters)
  const jpegs: Uint8Array[] = []
  for (const page of pages) {
    const blob = await new Promise<Blob | null>((r) => page.toBlob(r, "image/jpeg", 0.88))
    if (!blob) throw new Error("page render failed")
    jpegs.push(new Uint8Array(await blob.arrayBuffer()))
  }
  return buildEncryptedPdf(jpegs, password)
}
