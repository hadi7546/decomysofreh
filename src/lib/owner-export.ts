// Owner exports after unlock, rendered entirely on the owner's device:
// a letter as a picture, a letter as a link (the text rides in the URL
// fragment, which browsers never send to a server), a voice note as a
// video with its waveform.
// Nothing here uploads the decrypted letter or voice anywhere.
import { itemSvg } from "@/components/art/items"
import { LOGO_MARK_SVG } from "@/components/logo"
import { CDN_BASE, ITEMS, type ItemKind, type Sofreh } from "@/lib/catalog"

export type FalCard = { title: string; couplets: [string, string][]; summary?: string | null }
export type MessageCard = { sofrehName: string; guest: string; kind: ItemKind; message: string; photoSrc?: string | null; fal?: FalCard | null }

const INK = "#f6eddd"
const MUTED = "#cfbea6"
const GOLD = "#e7b45a"
const BG = "#0d0a08"

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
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

async function fontFamily() {
  const family = getComputedStyle(document.body).fontFamily.split(",")[0].trim() || "sans-serif"
  await Promise.race([
    Promise.all([document.fonts.load(`800 64px ${family}`), document.fonts.load(`400 40px ${family}`)]),
    new Promise((r) => setTimeout(r, 1500)),
  ]).catch(() => null)
  return family
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function backdrop(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, w, h)
  const glow = ctx.createRadialGradient(w / 2, h * 0.3, 0, w / 2, h * 0.3, w * 0.85)
  glow.addColorStop(0, "rgba(231,180,90,0.16)")
  glow.addColorStop(1, "rgba(13,10,8,0)")
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, w, h)
}

// Attached photo, contained with room around it; no frame or border.
function drawPhoto(ctx: CanvasRenderingContext2D, img: HTMLImageElement, cx: number, y: number, maxW: number, maxH: number): number {
  const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight)
  const w = img.naturalWidth * scale
  const h = img.naturalHeight * scale
  ctx.save()
  roundRect(ctx, cx - w / 2, y, w, h, 28)
  ctx.clip()
  ctx.drawImage(img, cx - w / 2, y, w, h)
  ctx.restore()
  return h
}

async function brand(ctx: CanvasRenderingContext2D, family: string, w: number, y: number, size = 40) {
  const pom = await svgImage(LOGO_MARK_SVG)
  ctx.direction = "rtl"
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.font = `800 ${size}px ${family}`
  ctx.fillStyle = GOLD
  const label = "سفره‌مو بچین"
  ctx.fillText(label, w / 2 + size * 0.7, y)
  if (pom) ctx.drawImage(pom, w / 2 + size * 0.7 - ctx.measureText(label).width / 2 - size * 1.5, y - size * 0.65, size * 1.3, size * 1.3)
  ctx.direction = "ltr"
  ctx.font = `700 ${Math.round(size * 0.82)}px ${family}`
  ctx.fillStyle = MUTED
  ctx.fillText("decomysofreh.ir", w / 2, y + size * 1.35)
}

// Greedy RTL wrap that keeps the author's own line breaks.
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = []
  for (const para of text.split("\n")) {
    let line = ""
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? line + " " + word : word
      if (line && ctx.measureText(next).width > maxWidth) {
        out.push(line)
        line = word
      } else line = next
    }
    out.push(line)
  }
  return out
}

const canvasFile = (canvas: HTMLCanvasElement, name: string) =>
  new Promise<File | null>((resolve) =>
    canvas.toBlob((blob) => resolve(blob ? new File([blob], name, { type: "image/png" }) : null), "image/png"),
  )

// Download name carries the letter writer so saved pictures do not mix
// up; Persian names stay Persian, path-hostile characters go, and a short
// item suffix keeps two letters from the same guest apart.
export function messageImageFilename(guest: string, unique?: string): string {
  const clean = guest
    .replace(/[\/:*?"<>|\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 60)
  const suffix = (unique ?? "").replace(/[^a-zA-Z0-9]/g, "").slice(-6)
  return "پیام-" + (clean || "مهمان") + (suffix ? "-" + suffix : "") + ".png"
}

// Same naming for the voice download, with the real container extension
// so the file opens in the phone's own player.
export function voiceFilename(guest: string, mime: string, unique?: string): string {
  const ext = mime.includes("mp4") || mime.includes("m4a") ? "m4a"
    : mime.includes("ogg") ? "ogg"
    : mime.includes("mpeg") || mime.includes("mp3") ? "mp3"
    : mime.includes("wav") ? "wav"
    : "webm"
  return messageImageFilename(guest, unique).replace(/^پیام-/, "پیام-صوتی-").replace(/\.png$/, "." + ext)
}

export async function renderMessageImage(card: MessageCard): Promise<File | null> {
  try {
    const family = await fontFamily()
    const W = 1080
    const probe = document.createElement("canvas").getContext("2d")
    if (!probe) return null
    // Shrink the letter type until the whole letter fits a tall card.
    let size = 46
    let lines: string[] = []
    for (; size >= 28; size -= 2) {
      probe.font = `400 ${size}px ${family}`
      lines = wrapLines(probe, card.message || "…", W - 220)
      if (lines.length * size * 1.85 <= 1180) break
    }
    const lineH = size * 1.85
    const photo = card.photoSrc ? await loadImage(card.photoSrc) : null
    const photoH = photo ? Math.min(640, (W - 220) * photo.naturalHeight / photo.naturalWidth) : 0
    // Hafez fal rides under the letter: heading, every couplet, then the
    // reading. Spacing separates it; no frame or box around it.
    const falCouplets = card.fal?.couplets.filter(([a, b]) => a || b) ?? []
    let falSummaryLines: string[] = []
    if (card.fal?.summary) {
      probe.font = `400 34px ${family}`
      falSummaryLines = wrapLines(probe, card.fal.summary, W - 220)
    }
    const falH = card.fal ? 150 + falCouplets.length * 132 + (falSummaryLines.length ? 56 + falSummaryLines.length * 60 : 0) + 72 : 0
    // Long letters get a tall card instead of running under the brand.
    const H = Math.max(1450, 660 + (photo ? photoH + 72 : 0) + lines.length * lineH + falH + 280)
    const canvas = document.createElement("canvas")
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext("2d")
    if (!ctx) return null
    backdrop(ctx, W, H)

    const artMarkup = itemSvg(card.kind, 360)
    const art = artMarkup ? await svgImage(artMarkup) : null
    if (art) ctx.drawImage(art, W / 2 - 130, 120, 260, 260)

    ctx.direction = "rtl"
    ctx.textAlign = "center"
    ctx.textBaseline = "top"
    ctx.font = `800 58px ${family}`
    ctx.fillStyle = INK
    ctx.fillText(card.guest, W / 2, 452)
    ctx.font = `400 36px ${family}`
    ctx.fillStyle = MUTED
    ctx.fillText(ITEMS[card.kind] + " برای سفره‌ی " + card.sofrehName, W / 2, 536)

    let y = 660
    if (photo) y += drawPhoto(ctx, photo, W / 2, y, W - 220, 640) + 72
    ctx.font = `400 ${size}px ${family}`
    ctx.fillStyle = INK
    for (const line of lines) {
      if (line) ctx.fillText(line, W / 2, y)
      y += lineH
    }
    if (card.fal) {
      y += 72
      ctx.font = `800 44px ${family}`
      ctx.fillStyle = GOLD
      ctx.fillText("فال حافظ", W / 2, y)
      y += 66
      ctx.font = `400 34px ${family}`
      ctx.fillStyle = MUTED
      ctx.fillText(card.fal.title, W / 2, y)
      y += 84
      ctx.font = `400 40px ${family}`
      ctx.fillStyle = INK
      for (const [a, b] of falCouplets) {
        if (a) ctx.fillText(a, W / 2, y)
        if (b) ctx.fillText(b, W / 2, y + 58)
        y += 132
      }
      if (falSummaryLines.length) {
        y += 56
        ctx.font = `400 34px ${family}`
        ctx.fillStyle = MUTED
        for (const line of falSummaryLines) {
          if (line) ctx.fillText(line, W / 2, y)
          y += 60
        }
      }
    }
    await brand(ctx, family, W, H - 150)
    return canvasFile(canvas, messageImageFilename(card.guest))
  } catch {
    return null
  }
}

// The letter travels inside the fragment: fragments stay in the browser,
// so the server only ever serves the empty viewer page.
export function messageLink(origin: string, card: MessageCard): string {
  const { photoSrc: _photoSrc, ...linkCard } = card
  const bytes = new TextEncoder().encode(JSON.stringify(linkCard))
  let bin = ""
  bytes.forEach((b) => (bin += String.fromCharCode(b)))
  const encoded = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  return origin + "/message#" + encoded
}

export function parseMessageLink(hash: string): MessageCard | null {
  try {
    const encoded = hash.replace(/^#/, "").replace(/-/g, "+").replace(/_/g, "/")
    const bin = atob(encoded + "=".repeat((4 - (encoded.length % 4)) % 4))
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
    const card = JSON.parse(new TextDecoder().decode(bytes)) as Partial<MessageCard>
    if (!card.guest || !card.message || !card.kind || !(card.kind in ITEMS)) return null
    const fal =
      card.fal && typeof card.fal.title === "string" && Array.isArray(card.fal.couplets)
        ? {
            title: card.fal.title.slice(0, 120),
            couplets: card.fal.couplets
              .filter((c): c is [string, string] => Array.isArray(c) && typeof c[0] === "string" && typeof c[1] === "string")
              .slice(0, 20)
              .map(([a, b]) => [a.slice(0, 200), b.slice(0, 200)] as [string, string]),
            summary: typeof card.fal.summary === "string" ? card.fal.summary.slice(0, 4000) : null,
          }
        : null
    return { sofrehName: card.sofrehName ?? "", guest: card.guest, kind: card.kind, message: card.message, fal }
  } catch {
    return null
  }
}

export function canShareFile(file: File): boolean {
  return typeof navigator.share === "function" && !!navigator.canShare?.({ files: [file] })
}

export async function shareFile(file: File, title: string): Promise<"shared" | "cancelled" | "unsupported"> {
  if (!canShareFile(file)) return "unsupported"
  try {
    await navigator.share({ files: [file], title })
    return "shared"
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return "cancelled"
    return "unsupported"
  }
}

export function downloadFile(file: File) {
  const url = URL.createObjectURL(file)
  const a = document.createElement("a")
  a.href = url
  a.download = file.name
  a.rel = "noopener"
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export async function shareOrDownload(file: File, title: string): Promise<"shared" | "downloaded" | "cancelled"> {
  const shared = await shareFile(file, title)
  if (shared !== "unsupported") return shared
  downloadFile(file)
  return "downloaded"
}

export async function shareTextLink(url: string, title: string): Promise<"shared" | "copied" | "cancelled"> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title, url })
      return "shared"
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return "cancelled"
    }
  }
  await navigator.clipboard.writeText(url)
  return "copied"
}

function recorderMime(): string | null {
  if (typeof MediaRecorder === "undefined") return null
  const candidates = [
    // No bare "video/mp4": Chromium claims it but encodes VP9/Opus into
    // the container, which many players refuse. Safari takes the AVC
    // form; Chromium falls through to WebM, which it encodes honestly.
    "video/mp4;codecs=avc1.640028,mp4a.40.2",
    "video/mp4;codecs=avc1",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ]
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? null
}

export const canRecordVideo = () =>
  typeof MediaRecorder !== "undefined" && typeof HTMLCanvasElement !== "undefined" && "captureStream" in HTMLCanvasElement.prototype && !!recorderMime()

function recordCanvas(canvas: HTMLCanvasElement, draw: (t: number) => void, durationMs: number, audioStream?: MediaStream): Promise<File | null> {
  const mime = recorderMime()
  if (!mime) return Promise.resolve(null)
  return new Promise((resolve) => {
    const stream = canvas.captureStream(30)
    audioStream?.getAudioTracks().forEach((t) => stream.addTrack(t))
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5_000_000, audioBitsPerSecond: 128_000 })
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    recorder.onstop = () => {
      const type = mime.split(";")[0]
      const ext = type === "video/mp4" ? "mp4" : "webm"
      resolve(chunks.length ? new File(chunks, "sofreh-video." + ext, { type }) : null)
    }
    recorder.onerror = () => resolve(null)
    const start = performance.now()
    // Interval, not requestAnimationFrame: rAF pauses when the page is
    // backgrounded or the screen dims, which used to stop the tick (and
    // with it the recording) a few seconds in, truncating long voices.
    const timer = setInterval(() => {
      const t = performance.now() - start
      draw(Math.min(t, durationMs))
      if (t >= durationMs) {
        clearInterval(timer)
        if (recorder.state !== "inactive") recorder.stop()
      }
    }, 33)
    draw(0)
    recorder.start(250)
  })
}

const faTime = (s: number) => {
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return (m + ":" + String(sec).padStart(2, "0")).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)])
}

export async function renderVoiceVideo(
  card: { sofrehName: string; guest: string; kind: ItemKind; message?: string; photoSrc?: string | null; fal?: FalCard | null; design?: Sofreh["design"]; imageSrc?: string | null },
  audioBlob: Blob,
  onProgress?: (ratio: number) => void,
): Promise<File | null> {
  try {
    if (!canRecordVideo()) return null
    const family = await fontFamily()
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const audioCtx = new Ctx()
    const buffer = await audioCtx.decodeAudioData(await audioBlob.arrayBuffer())
    const duration = Math.max(1, buffer.duration)

    // Waveform peaks from the decrypted samples, computed on-device.
    const bars = 72
    const channel = buffer.getChannelData(0)
    const peaks = Array.from({ length: bars }, (_, i) => {
      const from = Math.floor((i / bars) * channel.length)
      const to = Math.max(from + 1, Math.floor(((i + 1) / bars) * channel.length))
      let peak = 0
      for (let j = from; j < to; j += Math.max(1, Math.floor((to - from) / 400))) peak = Math.max(peak, Math.abs(channel[j]))
      return Math.min(1, peak)
    })

    const W = 720
    const H = 1280
    const canvas = document.createElement("canvas")
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext("2d")
    if (!ctx) return null
    const artMarkup = itemSvg(card.kind, 480)
    const art = artMarkup ? await svgImage(artMarkup) : null
    const pom = await svgImage(LOGO_MARK_SVG)
    const photo = card.photoSrc ? await loadImage(card.photoSrc) : null
    // No carpet backdrop here: its border reads as a frame around the
    // letter. Plain ground, and spacing does the separating instead.
    ctx.font = `400 36px ${family}`
    const letterLines = wrapLines(ctx, card.message || "", W - 176).slice(0, photo ? 3 : card.fal ? 3 : 6)

    const draw = (t: number) => {
      const progress = Math.min(1, t / (duration * 1000))
      onProgress?.(progress)
      backdrop(ctx, W, H)
      const pulse = 1 + Math.sin(t / 420) * 0.015
      const artSize = photo ? 148 : 252
      const artY = photo ? 64 : 132
      if (art) {
        const s = artSize * pulse
        ctx.drawImage(art, W / 2 - s / 2, artY - (s - artSize) / 2, s, s)
      }
      ctx.direction = "rtl"
      ctx.textAlign = "center"
      ctx.textBaseline = "top"
      ctx.font = `800 52px ${family}`
      ctx.fillStyle = INK
      ctx.fillText(card.guest, W / 2, photo ? 244 : 452)
      ctx.font = `400 31px ${family}`
      ctx.fillStyle = MUTED
      ctx.fillText("پیام صوتی برای سفره‌ی " + card.sofrehName, W / 2, photo ? 318 : 528)
      let letterY = 628
      if (photo) letterY = 392 + drawPhoto(ctx, photo, W / 2, 392, W - 176, 330) + 44
      ctx.font = `400 36px ${family}`; letterLines.forEach((line, i) => { const reveal = Math.min(1, Math.max(0, progress * (letterLines.length + 1) - i)); ctx.globalAlpha = 0.18 + reveal * 0.82; ctx.fillStyle = INK; if (line) ctx.fillText(line, W / 2, letterY + i * 54) }); ctx.globalAlpha = 1
      // Hafez fal under the letter excerpt, spacing only, no frame.
      if (card.fal && !photo) {
        const falY = letterY + letterLines.length * 54 + 36
        ctx.font = `800 34px ${family}`
        ctx.fillStyle = GOLD
        ctx.fillText("فال حافظ · " + card.fal.title, W / 2, falY)
        ctx.font = `400 33px ${family}`
        ctx.fillStyle = MUTED
        const first = card.fal.couplets[0]
        if (first?.[0]) ctx.fillText(first[0], W / 2, falY + 52)
        if (first?.[1]) ctx.fillText(first[1], W / 2, falY + 104)
      }

      const waveY = 1024
      const waveW = W - 176
      const barW = waveW / bars
      for (let i = 0; i < bars; i++) {
        const h = 12 + peaks[i] * 110
        const played = i / bars <= progress
        ctx.fillStyle = played ? GOLD : "rgba(207,190,166,0.35)"
        roundRect(ctx, 88 + i * barW + 1, waveY - h / 2, Math.max(2, barW - 3), h, 3)
        ctx.fill()
      }
      ctx.font = `700 32px ${family}`
      ctx.fillStyle = INK
      ctx.fillText(faTime(progress * duration) + " از " + faTime(duration), W / 2, 1096)
      ctx.direction = "rtl"
      ctx.font = `800 34px ${family}`
      ctx.fillStyle = GOLD
      ctx.fillText("سفره‌مو بچین", W / 2 + 24, 1152)
      if (pom) ctx.drawImage(pom, W / 2 - 110, 1146, 44, 44)
      ctx.direction = "ltr"
      ctx.font = `700 28px ${family}`
      ctx.fillStyle = MUTED
      ctx.fillText("decomysofreh.ir", W / 2, 1204)
    }

    const destination = audioCtx.createMediaStreamDestination()
    const source = audioCtx.createBufferSource()
    source.buffer = buffer
    source.connect(destination)
    // The render runs in real time; keep the screen on so the phone
    // does not sleep mid-voice and cut the video short.
    const wakeLock = await navigator.wakeLock?.request("screen").catch(() => null)
    const filePromise = recordCanvas(canvas, draw, duration * 1000 + 250, destination.stream)
    await audioCtx.resume()
    source.start()
    const file = await filePromise
    await wakeLock?.release().catch(() => null)
    await audioCtx.close().catch(() => null)
    if (file) {
      const ext = file.name.endsWith(".mp4") ? "mp4" : "webm"
      return new File([file], "sofreh-voice." + ext, { type: file.type })
    }
    return null
  } catch {
    return null
  }
}
