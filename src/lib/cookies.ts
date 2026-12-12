import { randomBytes } from "node:crypto"

export const OWNER_COOKIE = "__Host-sofreh_owner"
export const GUEST_COOKIE = "sofreh_guest"
export const CONTACT_COOKIE = "__Host-sofreh_contact"
export const OWNER_MAX_AGE = 30 * 24 * 60 * 60
export const ADMIN_MAX_AGE = 7 * 24 * 60 * 60
const GUEST_MAX_AGE = 365 * 24 * 60 * 60
const CONTACT_MAX_AGE = 180 * 24 * 60 * 60
const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/

export function readCookie(req: Request, name: string) {
  const m = (req.headers.get("cookie") ?? "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"))
  return m ? decodeURIComponent(m[1]) : undefined
}

export function cookie(name: string, value: string, maxAge: number) {
  return name + "=" + encodeURIComponent(value) + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + maxAge
}

// Returns the guest id from the cookie, or a fresh one (and the Set-Cookie header to send back)
export function guestId(req: Request) {
  const existing = readCookie(req, GUEST_COOKIE)
  if (existing && TOKEN_RE.test(existing)) return { id: existing, setCookie: null }
  const id = randomBytes(24).toString("base64url")
  return { id, setCookie: cookie(GUEST_COOKIE, id, GUEST_MAX_AGE) }
}

export const isContactToken = (value: string | undefined): value is string => !!value && TOKEN_RE.test(value)

// Support identity is deliberately separate from the guest cookie, so a
// contact message is never linked to the sender's sofreh placements.
export function contactId(req: Request) {
  const existing = readCookie(req, CONTACT_COOKIE)
  if (isContactToken(existing)) return { id: existing, setCookie: null }
  const id = randomBytes(24).toString("base64url")
  return { id, setCookie: cookie(CONTACT_COOKIE, id, CONTACT_MAX_AGE) }
}
