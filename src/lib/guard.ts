import { LIMITS } from "@/lib/catalog"

const hits = new Map<string, number[]>()
const MAX_ENTRIES = 50_000

// The reverse proxy sets x-real-ip and overwrites x-forwarded-for with the
// same address, so x-real-ip is the only header we trust. A client-supplied
// x-forwarded-for is ignored outright.
export const clientIp = (req: Request) => req.headers.get("x-real-ip")?.trim() || "local"

// Drop the oldest buckets first (Map preserves insertion order) instead of
// flushing the whole table, so a flood of new keys can never un-limit an
// existing bucket.
function evictOldest(map: Map<string, unknown>) {
  while (map.size > MAX_ENTRIES) {
    const first = map.keys().next().value
    if (first === undefined) break
    map.delete(first)
  }
}

// shortcut: in-memory, per process; fine for one container, move to SQLite if scaled out
export function rateLimited(req: Request, bucket: string, max: number, windowMs = 10 * 60_000) {
  const key = bucket + ":" + clientIp(req)
  const now = Date.now()
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
  if (list.length >= max) return true
  list.push(now)
  if (!hits.has(key)) evictOldest(hits)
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

// Failed logins lock only the (IP, account) pair: 5 fails in 15 minutes.
// A much higher per-account global threshold (50 in 15 minutes) stays as an
// abuse backstop, so one attacker cannot lock out every other IP, and one
// distributed attack still gets stopped.
const fails = new Map<string, number[]>()
const LOGIN_WINDOW = 15 * 60_000
const GLOBAL_FAIL_LIMIT = 50
const pairKey = (req: Request, account: string) => "pair:" + clientIp(req) + ":" + account
const globalKey = (account: string) => "global:" + account
const recent = (key: string) => (fails.get(key) ?? []).filter((t) => Date.now() - t < LOGIN_WINDOW)

export function loginLocked(req: Request, account: string) {
  return recent(pairKey(req, account)).length >= 5 || recent(globalKey(account)).length >= GLOBAL_FAIL_LIMIT
}

export function noteLoginFail(req: Request, account: string) {
  if (!fails.has(pairKey(req, account)) || !fails.has(globalKey(account))) evictOldest(fails)
  for (const key of [pairKey(req, account), globalKey(account)]) fails.set(key, [...recent(key), Date.now()])
}

// Reserve a login attempt BEFORE the expensive password check: the attempt
// is recorded up front and counts toward the lock, so parallel attempts
// cannot all slip past loginLocked while their scrypt is still running.
// Returns the reservation stamp, or null when already locked. On success
// the caller clears the reservation; on failure it simply stays as the
// recorded fail (no second noteLoginFail).
export function beginLoginAttempt(req: Request, account: string): number | null {
  if (loginLocked(req, account)) return null
  const stamp = Date.now()
  if (!fails.has(pairKey(req, account)) || !fails.has(globalKey(account))) evictOldest(fails)
  for (const key of [pairKey(req, account), globalKey(account)]) fails.set(key, [...recent(key), stamp])
  return stamp
}

export function clearLoginAttempt(req: Request, account: string, stamp: number) {
  for (const key of [pairKey(req, account), globalKey(account)]) {
    const list = recent(key)
    const idx = list.indexOf(stamp)
    if (idx >= 0) list.splice(idx, 1)
    fails.set(key, list)
  }
}
