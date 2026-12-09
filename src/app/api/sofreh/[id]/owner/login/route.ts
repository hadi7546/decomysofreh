import { cookie, OWNER_COOKIE, OWNER_MAX_AGE } from "@/lib/cookies"
import { checkPassword, newSession } from "@/lib/db"
import { bad, loginLocked, noteLoginFail } from "@/lib/guard"

const WRONG = "رمز درست نیست."

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (loginLocked(req, id)) return bad("چند بار رمز اشتباه زدی. ۱۵ دقیقه دیگه دوباره امتحان کن.", 429)
  const b = await req.json().catch(() => null)
  const password = b?.password
  if (typeof password !== "string" || password.length > 200 || !checkPassword(id, password)) {
    noteLoginFail(req, id)
    return bad(WRONG, 401)
  }
  const res = Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
  res.headers.append("Set-Cookie", cookie(OWNER_COOKIE, newSession(id), OWNER_MAX_AGE))
  return res
}
