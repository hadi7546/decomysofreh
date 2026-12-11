import { ADMIN_COOKIE, checkAdminPassword, isAdminPath } from "@/lib/admin"
import { ADMIN_MAX_AGE, cookie } from "@/lib/cookies"
import { newAdminSession } from "@/lib/db"
import { bad, loginLocked, noteLoginFail } from "@/lib/guard"
import { readJsonCapped } from "@/lib/body"

export async function POST(req: Request) {
  const capped = await readJsonCapped(req)
  if (!capped.ok) return bad(capped.tooLarge ? "پیام خیلی بلنده." : "درخواست نامعتبره.", capped.tooLarge ? 413 : 400)
  const b = capped.value as { slug?: unknown; password?: unknown } | null
  if (!b || typeof b.slug !== "string" || !isAdminPath(b.slug)) return new Response(null, { status: 404 })
  if (loginLocked(req, "admin")) return bad("چند بار رمز اشتباه زدی. ۱۵ دقیقه دیگه دوباره امتحان کن.", 429)
  const password = b.password
  if (typeof password !== "string" || password.length > 200 || !checkAdminPassword(password)) {
    noteLoginFail(req, "admin")
    return bad("رمز درست نیست.", 401)
  }
  const res = Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
  res.headers.append("Set-Cookie", cookie(ADMIN_COOKIE, newAdminSession(), ADMIN_MAX_AGE))
  return res
}
