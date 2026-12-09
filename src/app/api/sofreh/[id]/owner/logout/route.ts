import { cookie, OWNER_COOKIE, readCookie } from "@/lib/cookies"
import { endSession } from "@/lib/db"

export async function POST(req: Request) {
  endSession(readCookie(req, OWNER_COOKIE))
  const res = Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
  res.headers.append("Set-Cookie", cookie(OWNER_COOKIE, "", 0))
  return res
}
