import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import { ADMIN_COOKIE } from "@/lib/admin"
import { getSetting, hasAdminSession, setSetting } from "@/lib/db"

export const dynamic = "force-dynamic"

const TOKEN_URL = "https://dash.cloudflare.com/oauth2/token"
const CLIENT_ID = process.env.CLOUDFLARE_CLIENT_ID
const CLIENT_SECRET = process.env.CLOUDFLARE_CLIENT_SECRET
const REDIRECT_URI = process.env.CLOUDFLARE_REDIRECT_URI

async function requireAdmin() {
  if (!(await hasAdminSession((await cookies()).get(ADMIN_COOKIE)?.value))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }
  return null
}

// Refresh the access token using the stored refresh token.
// Returns the new access token, or null if refresh fails (e.g. token revoked).
export async function cfAccessToken(): Promise<string | null> {
  // If we have a valid access token, return it
  const cached = getSetting("cf_access_token")
  const expires = Number(getSetting("cf_expires_at") ?? "0")
  if (cached && expires > Date.now() + 60_000) return cached

  // Try refreshing
  const refresh = getSetting("cf_refresh_token")
  if (!refresh || !CLIENT_ID || !CLIENT_SECRET) return null

  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        refresh_token: refresh,
      }),
    })

    if (!res.ok) {
      // refresh failed — clear stored tokens so admin can re-auth
      setSetting("cf_access_token", "")
      setSetting("cf_refresh_token", "")
      setSetting("cf_expires_at", "0")
      return null
    }

    const json = await res.json()
    setSetting("cf_access_token", json.access_token)
    setSetting("cf_refresh_token", json.refresh_token ?? refresh)
    // expires_in is in seconds
    setSetting("cf_expires_at", String(Date.now() + (json.expires_in ?? 3600) * 1000))
    return json.access_token
  } catch {
    return cached // network error — try the cached token anyway
  }
}

export function cfIsConfigured() {
  return !!(CLIENT_ID && CLIENT_SECRET && REDIRECT_URI && getSetting("cf_refresh_token"))
}

// GET /api/admin/cloudflare/auth — initiates OAuth flow
export async function GET() {
  const unauth = await requireAdmin()
  if (unauth) return unauth

  if (!CLIENT_ID || !REDIRECT_URI) {
    return NextResponse.json({ error: "CLOUDFLARE_CLIENT_ID and CLOUDFLARE_REDIRECT_URI must be set" }, { status: 400 })
  }

  const url = new URL("https://dash.cloudflare.com/oauth2/auth")
  url.searchParams.set("client_id", CLIENT_ID)
  url.searchParams.set("redirect_uri", REDIRECT_URI)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("scope", "com.cloudflare.api.account.zone:read")

  return NextResponse.redirect(url)
}