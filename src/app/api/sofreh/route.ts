import { randomBytes } from "node:crypto"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import sharp from "sharp"

import { CARPETS } from "@/lib/catalog"
import { createSofreh, resolveReferrer, sofrehCapReached, UPLOAD_DIR } from "@/lib/db"
import { isAuthKey, isPublicKey, isSalt, isWrapped } from "@/lib/e2e"
import { bad, cleanName, rateLimited } from "@/lib/guard"
import { readFormCapped } from "@/lib/body"

const MAX_UPLOAD = 2 * 1024 * 1024
const FORMATS = ["jpeg", "png", "webp"]
// Output is 900x1200; 8MP in is plenty. A larger cap lets one legal JPEG
// decode to more RAM than the container has and OOM-kill the process.
const MAX_PIXELS = 8_000_000

const FULL = "ظرفیت سفره‌ها فعلاً پر شده؛ یه کم دیگه سر بزن."

export async function POST(req: Request) {
  if (rateLimited(req, "create", 10)) return bad("چند دقیقه صبر کن و دوباره امتحان کن.", 429)
  // cap check before any body parsing or image work; createSofreh re-checks
  // synchronously at insert time, so this early exit is only a shortcut
  if (sofrehCapReached()) return bad(FULL, 409)
  // The cap is enforced while streaming, before any parsing, so a lying or
  // absent Content-Length header cannot make the server buffer an unbounded body.
  // The sharp call below also caps input pixels (limitInputPixels) against
  // decompression bombs.
  const capped = await readFormCapped(req, MAX_UPLOAD + 100_000)
  if (!capped.ok) return bad(capped.tooLarge ? "عکس باید کمتر از ۲ مگابایت باشه." : "درخواست نامعتبره.", capped.tooLarge ? 413 : 400)
  const form = capped.value
  // honeypot: bots fill every field, people never see this one
  if (form.get("website")) return Response.json({ id: newFake() })
  const name = cleanName(form.get("name"))
  if (!name) return bad("اسمت رو بنویس، حداکثر ۴۰ حرف.")
  // the browser sends keys derived from the password, never the password itself
  const keys = { kdfSalt: form.get("kdfSalt"), authKey: form.get("authKey"), pubKey: form.get("pubKey"), wrappedKey: form.get("wrappedKey") }
  if (!isSalt(keys.kdfSalt) || !isAuthKey(keys.authKey) || !isWrapped(keys.wrappedKey) || !(await isPublicKey(keys.pubKey))) return bad("درخواست نامعتبره.")
  const design = form.get("design")
  let image: string | null = null
  if (design === "upload") {
    const file = form.get("image")
    if (!(file instanceof File) || file.size === 0) return bad("یه عکس انتخاب کن.")
    if (file.size > MAX_UPLOAD) return bad("عکس باید کمتر از ۲ مگابایت باشه.", 413)
    try {
      const img = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: MAX_PIXELS })
      const { format, width, height } = await img.metadata()
      if (!format || !FORMATS.includes(format)) return bad("فقط عکس (JPG، PNG یا WebP) قبوله.")
      if (!width || !height || width * height > MAX_PIXELS) return bad("عکس خیلی بزرگه؛ یه عکس کوچیک‌تر انتخاب کن.")
      image = randomBytes(16).toString("hex") + ".webp"
      mkdirSync(UPLOAD_DIR, { recursive: true })
      // re-encode: drops EXIF/GPS and anything that is not pixels
      await img.rotate().resize(900, 1200, { fit: "cover" }).webp({ quality: 80 }).toFile(join(/*turbopackIgnore: true*/ UPLOAD_DIR, image))
    } catch (e) {
      if (String(e).includes("pixel limit")) return bad("عکس خیلی بزرگه؛ یه عکس کوچیک‌تر انتخاب کن.")
      return bad("فقط عکس (JPG، PNG یا WebP) قبوله.")
    }
  } else if (typeof design !== "string" || !Object.hasOwn(CARPETS, design)) {
    return bad("یه طرح انتخاب کن.")
  }
  // referral source (?from= on the landing link, forwarded by the form);
  // unknown values count as direct, never block the creation
  const referrerId = resolveReferrer(form.get("from"))
  const id = await createSofreh(name, design, image, keys as { kdfSalt: string; authKey: string; pubKey: string; wrappedKey: string }, referrerId)
  if (!id) return bad(FULL, 409)
  return Response.json({ id })
}

const newFake = () => randomBytes(12).toString("base64url")
