import { createHash, randomBytes } from "node:crypto"
import { mkdirSync } from "node:fs"
import { writeFile, unlink } from "node:fs/promises"
import { join } from "node:path"

import { ITEMS, LIMITS, type ItemKind } from "@/lib/catalog"
import { FILE_UPLOAD_GROUPS, MAX_AUDIO_SEALED, MAX_FILE, MAX_ITEMS } from "@/lib/config"
import { guestId } from "@/lib/cookies"
import { addItem, AUDIO_DIR, audioEnabled, countItems, createContinuation, FILE_DIR, fileUploadEnabled, getSofreh, groupIdOf, guestItemInChain, hashToken, publicItems, sofrehPages } from "@/lib/db"
import { nearestFreeSpot } from "@/lib/placement"
import { isAudioEnc, isSealed } from "@/lib/e2e"
import { bad, cleanName, cleanText, rateLimited } from "@/lib/guard"
import { isGhazal } from "@/lib/hafez"
import { boardCacheBust, boardCacheGet, boardCacheSet } from "@/lib/board-cache"
import { readFormCapped, readJsonCapped } from "@/lib/body"
import { isExecutableBytes } from "@/lib/filecheck"

const inUnit = (v: unknown) => typeof v === "number" && v >= 0 && v <= 1

// Multipart bodies can be megabytes; bound how many are buffered at once
// so a burst of uploads cannot multiply into container-sized memory.
let formReadsInFlight = 0
const MAX_FORM_READS = 4

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (rateLimited(req, "item", 20)) return bad("چند دقیقه صبر کن و دوباره امتحان کن.", 429)
  const isForm = (req.headers.get("content-type") ?? "").includes("multipart/form-data")
  // Permission BEFORE the body is read: multipart only exists for a file
  // attach or a voice note, so a sofreh that allows neither (or only the
  // 1MB voice note) never makes the server buffer a 10MB body first and
  // check later. The cap is enforced while streaming, before parsing, so
  // a lying or absent Content-Length cannot buffer an unbounded body.
  const sofreh = getSofreh(id)
  if (!sofreh) return bad("این سفره پیدا نشد.", 404)
  const groupId = groupIdOf(id) ?? id
  const allowFile = FILE_UPLOAD_GROUPS.has(groupId) && fileUploadEnabled()
  const allowAudio = !!sofreh.pubKey && audioEnabled()
  let cap = 8_000
  if (isForm) {
    if (!allowFile && !allowAudio) return bad("روی این سفره نمی‌شه فایل ضمیمه کرد.", 400)
    cap = (allowFile ? MAX_FILE : MAX_AUDIO_SEALED) + 200_000
    if (formReadsInFlight >= MAX_FORM_READS) return bad("چند دقیقه صبر کن و دوباره امتحان کن.", 429)
    formReadsInFlight++
  }
  // Normalize both bodies to one shape; file is only ever read from multipart
  let b: { kind: unknown; x: unknown; y: unknown; guest: unknown; enc: unknown; message: unknown; falId: unknown; website: unknown }
  let file: File | null = null
  let fileBytes: Buffer | null = null
  let audio: File | null = null
  let audioMeta: unknown = null
  if (isForm) {
    let capped
    try {
      capped = await readFormCapped(req, cap)
    } finally {
      formReadsInFlight--
    }
    if (!capped.ok) return bad(capped.tooLarge ? "پیام خیلی بلنده." : "درخواست نامعتبره.", capped.tooLarge ? 413 : 400)
    const form = capped.value
    const encRaw = form.get("enc")
    let enc: unknown = null
    if (typeof encRaw === "string" && encRaw) {
      try {
        enc = JSON.parse(encRaw)
      } catch {
        enc = null
      }
    }
    const audioEncRaw = form.get("audioEnc")
    if (typeof audioEncRaw === "string" && audioEncRaw) {
      try {
        audioMeta = JSON.parse(audioEncRaw)
      } catch {
        audioMeta = null
      }
    }
    const falRaw = form.get("falId")
    const num = (v: FormDataEntryValue | null) => (typeof v === "string" && v !== "" ? Number(v) : null)
    b = {
      kind: form.get("kind"),
      x: num(form.get("x")),
      y: num(form.get("y")),
      guest: form.get("guest"),
      enc,
      message: form.get("message"),
      falId: falRaw != null && falRaw !== "" ? Number(falRaw) : null,
      website: form.get("website"),
    }
    const f = form.get("file")
    if (f instanceof File) file = f
    const a = form.get("audio")
    if (a instanceof File) audio = a
  } else {
    const capped = await readJsonCapped(req, cap)
    if (!capped.ok) return bad(capped.tooLarge ? "پیام خیلی بلنده." : "درخواست نامعتبره.", capped.tooLarge ? 413 : 400)
    const json = capped.value
    if (!json || typeof json !== "object") return bad("درخواست نامعتبره.")
    b = json as typeof b
  }
  if (b.website) return Response.json({ ok: true })
  if (typeof b.kind !== "string" || !Object.hasOwn(ITEMS, b.kind)) return bad("یه چیزی برای سفره‌ی یلدا انتخاب کن.")
  if (!inUnit(b.x) || !inUnit(b.y)) return bad("جای نامعتبر.")
  const guest = cleanName(b.guest)
  if (!guest) return bad("اسمت رو بنویس، حداکثر ۴۰ حرف.")
  // E2E sofreh: only the sealed message is accepted, the server never sees the text
  let message = ""
  let enc: string | null = null
  if (sofreh.pubKey) {
    if (!isSealed(b.enc)) return bad("پیام رمزنگاری نشده. صفحه رو دوباره باز کن.")
    enc = JSON.stringify({ epk: b.enc.epk, iv: b.enc.iv, ct: b.enc.ct })
  } else {
    const text = cleanText(b.message, LIMITS.message, true)
    if (!text) return bad("یه پیام بنویس، حداکثر ۵۰۰ حرف.")
    message = text
  }
  const guestCookie = guestId(req)
  const guestHash = hashToken(guestCookie.id)
  if (guestItemInChain(groupId, guestHash)) return bad("تو قبلا به چیدن این سفره کمک کردی! سفره‌های دیگه‌ای رو پیدا کن.", 409)
  let falId: number | null = null
  if (b.falId != null) {
    if (b.kind !== "divan") return bad("فال فقط کنار دیوان حافظ گذاشته می‌شه.")
    const ok = await isGhazal(b.falId).catch(() => false)
    if (!ok) return bad("فال پیدا نشد، دوباره بگیر.")
    falId = b.falId as number
  }
  // a file is accepted only on a file-enabled sofreh, and only while the admin toggle is on; any extension, at most MAX_FILE.
  // Executables and scripts are rejected by content, never by extension.
  if (file) {
    if (!allowFile) return bad("روی این سفره نمی‌شه فایل ضمیمه کرد.", 400)
    if (file.size === 0 || file.size > MAX_FILE) return bad("فایل باید کمتر از ۱۰ مگابایت باشه.", 413)
    fileBytes = Buffer.from(await file.arrayBuffer())
    if (isExecutableBytes(fileBytes)) return bad("فایل اجرایی قابل قبول نیست.", 400)
  }
  // a voice note is accepted only on an E2E sofreh, sealed in the guest browser, and only while the admin toggle is on; at most MAX_AUDIO_RAW of raw audio
  if (audio || audioMeta) {
    if (!sofreh.pubKey) return bad("روی این سفره نمی‌شه صدا ضبط کرد.", 400)
    if (!audioEnabled()) return bad("ضبط صدا فعلاً خاموشه.", 400)
    if (!audio || !isAudioEnc(audioMeta)) return bad("صدا کامل نیست. دوباره ضبط کن.")
    if (audio.size === 0 || audio.size > MAX_AUDIO_SEALED) return bad("صدا باید کمتر از ۱ مگابایت باشه.", 413)
  }
  // store the file under a random hex name (never the user-supplied name); the original name stays only in the DB
  let fileName: string | null = null
  let fileStored: string | null = null
  let fileSize: number | null = null
  let fileType: string | null = null
  if (file) {
    fileStored = randomBytes(16).toString("hex")
    fileName = file.name.slice(0, 200)
    fileSize = file.size
    fileType = file.type || null
    mkdirSync(FILE_DIR, { recursive: true })
    await writeFile(join(/*turbopackIgnore: true*/ FILE_DIR, fileStored), fileBytes ?? Buffer.from(await file.arrayBuffer()))
  }
  // store the sealed audio under a random hex name; only its metadata (ephemeral key, IV, mime) goes in the DB
  let audioStored: string | null = null
  let audioEnc: string | null = null
  if (audio && isAudioEnc(audioMeta)) {
    audioStored = randomBytes(16).toString("hex")
    audioEnc = JSON.stringify({ epk: audioMeta.epk, iv: audioMeta.iv, mime: audioMeta.mime })
    mkdirSync(AUDIO_DIR, { recursive: true })
    await writeFile(join(/*turbopackIgnore: true*/ AUDIO_DIR, audioStored), Buffer.from(await audio.arrayBuffer()))
  }
  // Everything from here to the insert is synchronous with no await, so
  // the capacity and one-per-guest checks below are atomic against other
  // placements whose file/audio writes finished in the meantime. (The
  // earlier checks are only a fast path; these are the real ones.)
  const cleanup = async () => {
    if (fileStored) await unlink(join(/*turbopackIgnore: true*/ FILE_DIR, fileStored)).catch(() => null)
    if (audioStored) await unlink(join(/*turbopackIgnore: true*/ AUDIO_DIR, audioStored)).catch(() => null)
  }
  if (guestItemInChain(groupId, guestHash)) {
    await cleanup()
    return bad("تو قبلا به چیدن این سفره کمک کردی! سفره‌های دیگه‌ای رو پیدا کن.", 409)
  }
  // a full page spills over to the next one; a new page opens when the chain runs out
  let targetId = id
  let pages = sofrehPages(id)
  for (let n = 0; n < 100; n++) {
    if (countItems(targetId) < MAX_ITEMS) break
    const idx = pages.findIndex((p) => p.id === targetId)
    const next = pages[idx + 1]
    if (next) {
      targetId = next.id
      continue
    }
    const created = createContinuation(sofreh)
    if (!created) {
      await cleanup()
      return bad("این سفره دیگه جا نداره.", 409)
    }
    targetId = created
    pages = sofrehPages(id)
  }
  if (countItems(targetId) >= MAX_ITEMS) {
    await cleanup()
    return bad("این سفره دیگه جا نداره.", 409)
  }
  // dropped on an occupied spot: slide to the nearest free one.
  const spot = nearestFreeSpot(b.x as number, b.y as number, publicItems(targetId))
  let itemId: string
  try {
    itemId = addItem({ sofrehId: targetId, kind: b.kind as ItemKind, x: spot.x, y: spot.y, guest, message, enc, falId, guestHash, fileName, fileStored, fileSize, fileType, audioStored, audioEnc })
  } catch (e) {
    await cleanup()
    if (String(e).includes("UNIQUE")) return bad("تو قبلا به چیدن این سفره کمک کردی! سفره‌های دیگه‌ای رو پیدا کن.", 409)
    throw e
  }
  boardCacheBust(targetId)
  const res = Response.json({ id: itemId, sofrehId: targetId, x: spot.x, y: spot.y, nudged: spot.nudged, file: file ? { name: fileName, size: fileSize } : null })
  if (guestCookie.setCookie) res.headers.append("Set-Cookie", guestCookie.setCookie)
  return res
}

// Live board refresh while a guest is placing: current gift positions for
// every page of the chain, so simultaneous placements appear. Same public
// data as the guest page (names blanked when the owner hid them), one
// indexed query per page, and a 2s shared cache + ETag so a crowd of
// pollers costs the server almost nothing.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const sofreh = getSofreh(id)
  if (!sofreh) return bad("این سفره پیدا نشد.", 404)
  // Real 2s in-process memo (board-cache), keyed by id + hide_names state;
  // placement/move bust the chain, so pollers never wait out the TTL for
  // a gift that just landed.
  const key = id + "|" + (sofreh.hideNames ? "1" : "0")
  let hit = boardCacheGet(key)
  if (!hit) {
    const pages = sofrehPages(id)
    const body = JSON.stringify({
      pages: pages.map((p) => ({
        id: p.id,
        design: p.design,
        image: p.image,
        hideNames: p.hideNames,
        items: publicItems(p.id, p.hideNames),
      })),
    })
    const etag = '"' + createHash("sha256").update(body).digest("hex").slice(0, 16) + '"'
    boardCacheSet(key, body, etag, pages.map((p) => p.id))
    hit = { body, etag }
  }
  const { body, etag } = hit
  const headers = { "Content-Type": "application/json", "Cache-Control": "public, max-age=2, stale-while-revalidate=3", ETag: etag }
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers })
  return new Response(body, { headers })
}
