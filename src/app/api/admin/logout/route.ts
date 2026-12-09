import { ADMIN_COOKIE, adminSignedIn } from "@/lib/admin"
import { cookie, readCookie } from "@/lib/cookies"
import { endAdminSession } from "@/lib/db"

export async function POST(req: Request) {
  if (!(await adminSignedIn())) return new Response(null, { status: 404 })
  endAdminSession(readCookie(req, ADMIN_COOKIE))
  const res = Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
  res.headers.append("Set-Cookie", cookie(ADMIN_COOKIE, "", 0))
  return res
}
