import { scryptSync, timingSafeEqual } from "node:crypto"
import { cookies } from "next/headers"

import { hasAdminSession } from "@/lib/db"

export const ADMIN_COOKIE = "__Host-sofreh_admin"

// Slug from env; anything not matching it (or a missing/short slug) is a normal 404
export function isAdminPath(slug: string) {
  const want = process.env.ADMIN_PATH ?? ""
  return want.length >= 16 && slug === want
}

// ADMIN_PASSWORD_HASH format: scrypt$<salt hex>$<hash hex>
export function checkAdminPassword(password: string) {
  const [scheme, saltHex, hashHex] = (process.env.ADMIN_PASSWORD_HASH ?? "").split("$")
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false
  const want = Buffer.from(hashHex, "hex")
  const got = scryptSync(password, Buffer.from(saltHex, "hex"), want.length)
  return want.length > 0 && timingSafeEqual(got, want)
}

export async function adminSignedIn() {
  return hasAdminSession((await cookies()).get(ADMIN_COOKIE)?.value)
}
