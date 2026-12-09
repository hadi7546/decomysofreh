import { LIMITS } from "@/lib/catalog"

const hits = new Map<string, number[]>()

// shortcut: in-memory, per process; fine for one container, move to SQLite if scaled out
export function rateLimited(req: Request, bucket: string, max: number, windowMs = 10 * 60_000) {
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local"
  const key = bucket + ":" + ip
  const now = Date.now()
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
  if (hits.size > 50_000) hits.clear()
  if (list.length >= max) return true
  list.push(now)
  hits.set(key, list)
  return false
}

// Trim, drop control/bidi-override chars, collapse spaces; null if empty or too long
export function cleanText(v: unknown, max: number, multiline = false) {
  if (typeof v !== "string") return null
  let s = v.normalize("NFC").replace(/[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, "")
  s = multiline ? s.replace(/\n{3,}/g, "\n\n").replace(/[ \t]+/g, " ") : s.replace(/\s+/g, " ")
  s = s.trim()
  return s && [...s].length <= max ? s : null
}

export const cleanName = (v: unknown) => cleanText(v, LIMITS.name)

export const bad = (msg: string, status = 400) => Response.json({ error: msg }, { status })

// Failed owner logins, per IP and per sofreh: 5 fails in 15 minutes locks that key
const fails = new Map<string, number[]>()
const LOGIN_WINDOW = 15 * 60_000
const clientIp = (req: Request) => req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local"
const recent = (key: string) => (fails.get(key) ?? []).filter((t) => Date.now() - t < LOGIN_WINDOW)

export function loginLocked(req: Request, sofrehId: string) {
  return recent("ip:" + clientIp(req)).length >= 5 || recent("s:" + sofrehId).length >= 5
}

export function noteLoginFail(req: Request, sofrehId: string) {
  if (fails.size > 50_000) fails.clear()
  for (const key of ["ip:" + clientIp(req), "s:" + sofrehId]) fails.set(key, [...recent(key), Date.now()])
}
