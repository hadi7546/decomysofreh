import { ADMIN_COOKIE, checkAdminPassword, isAdminPath } from "@/lib/admin"
import { cookie, OWNER_MAX_AGE } from "@/lib/cookies"
import { newAdminSession } from "@/lib/db"
import { bad, loginLocked, noteLoginFail } from "@/lib/guard"

export async function POST(req: Request) {
  const b = await req.json().catch(() => null)
  if (!b || typeof b.slug !== "string" || !isAdminPath(b.slug)) return new Response(null, { status: 404 })
  if (loginLocked(req, "admin")) return bad("چند بار رمز اشتباه زدی. ۱۵ دقیقه دیگه دوباره امتحان کن.", 429)
  const password = b.password
  if (typeof password !== "string" || password.length > 200 || !checkAdminPassword(password)) {
    noteLoginFail(req, "admin")
    return bad("رمز درست نیست.", 401)
  }
  const res = Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
  res.headers.append("Set-Cookie", cookie(ADMIN_COOKIE, newAdminSession(), OWNER_MAX_AGE))
  return res
}
