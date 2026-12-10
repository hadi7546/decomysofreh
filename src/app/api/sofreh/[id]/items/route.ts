import { ITEMS, LIMITS } from "@/lib/catalog"
import { MAX_ITEMS } from "@/lib/config"
import { guestId } from "@/lib/cookies"
import { addItem, countItems, createContinuation, getSofreh, groupIdOf, guestItemInChain, hashToken, sofrehPages } from "@/lib/db"
import { isSealed } from "@/lib/e2e"
import { bad, cleanName, cleanText, rateLimited } from "@/lib/guard"
import { isGhazal } from "@/lib/hafez"

const inUnit = (v: unknown) => typeof v === "number" && v >= 0 && v <= 1

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (rateLimited(req, "item", 20)) return bad("چند دقیقه صبر کن و دوباره امتحان کن.", 429)
  if (Number(req.headers.get("content-length") ?? 0) > 8_000) return bad("پیام خیلی بلنده.", 413)
  const b = await req.json().catch(() => null)
  if (!b || typeof b !== "object") return bad("درخواست نامعتبره.")
  if (b.website) return Response.json({ ok: true })
  const sofreh = getSofreh(id)
  if (!sofreh) return bad("این سفره پیدا نشد.", 404)
  if (typeof b.kind !== "string" || !Object.hasOwn(ITEMS, b.kind)) return bad("یه هدیه از سفره‌ی یلدا انتخاب کن.")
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
  const groupId = groupIdOf(id) ?? id
  if (guestItemInChain(groupId, guestHash)) return bad("تو قبلاً یه هدیه روی این سفره گذاشتی.", 409)
  let falId: number | null = null
  if (b.falId != null) {
    if (b.kind !== "divan") return bad("فال فقط کنار دیوان حافظ گذاشته می‌شه.")
    const ok = await isGhazal(b.falId).catch(() => false)
    if (!ok) return bad("فال پیدا نشد، دوباره بگیر.")
    falId = b.falId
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
    if (!created) return bad("این سفره دیگه جا نداره.", 409)
    targetId = created
    pages = sofrehPages(id)
  }
  if (countItems(targetId) >= MAX_ITEMS) return bad("این سفره دیگه جا نداره.", 409)
  let itemId: string
  try {
    itemId = addItem({ sofrehId: targetId, kind: b.kind, x: b.x, y: b.y, guest, message, enc, falId, guestHash })
  } catch (e) {
    if (String(e).includes("UNIQUE")) return bad("تو قبلاً یه هدیه روی این سفره گذاشتی.", 409)
    throw e
  }
  const res = Response.json({ id: itemId, sofrehId: targetId })
  if (guestCookie.setCookie) res.headers.append("Set-Cookie", guestCookie.setCookie)
  return res
}
