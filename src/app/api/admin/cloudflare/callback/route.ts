import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import { ADMIN_COOKIE } from "@/lib/admin"
import { hasAdminSession, setSetting } from "@/lib/db"

export const dynamic = "force-dynamic"

const TOKEN_URL = "https://dash.cloudflare.com/oauth2/token"
const CLIENT_ID = process.env.CLOUDFLARE_CLIENT_ID
const CLIENT_SECRET = process.env.CLOUDFLARE_CLIENT_SECRET
const REDIRECT_URI = process.env.CLOUDFLARE_REDIRECT_URI

// GET /api/admin/cloudflare/callback?code=...&state=...
export async function GET(req: Request) {
  // Check admin session before processing
  if (!(await hasAdminSession((await cookies()).get(ADMIN_COOKIE)?.value))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const url = new URL(req.url)
  const code = url.searchParams.get("code")
  const error = url.searchParams.get("error")

  if (error) {
    return NextResponse.json({ error: `Cloudflare OAuth error: ${error}` }, { status: 400 })
  }

  if (!code || !CLIENT_ID || !CLIENT_SECRET || !REDIRECT_URI) {
    return NextResponse.json({ error: "Missing code or server misconfiguration" }, { status: 400 })
  }

  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        redirect_uri: REDIRECT_URI,
        code,
      }),
    })

    if (!res.ok) {
      const text = await res.text().catch(() => "unknown")
      return NextResponse.json({ error: `Token exchange failed: ${res.status} ${text}` }, { status: 502 })
    }

    const json = await res.json()

    if (!json.access_token) {
      return NextResponse.json({ error: "Cloudflare did not return an access token" }, { status: 502 })
    }

    setSetting("cf_access_token", json.access_token)
    if (json.refresh_token) setSetting("cf_refresh_token", json.refresh_token)
    setSetting("cf_expires_at", String(Date.now() + (json.expires_in ?? 3600) * 1000))

    // Redirect back to the admin page
    const adminPath = process.env.ADMIN_PATH
    const redirect = adminPath ? `/${adminPath}` : "/"
    return NextResponse.redirect(new URL(redirect, req.url))
  } catch (e) {
    return NextResponse.json({ error: `Token exchange failed: ${String(e)}` }, { status: 502 })
  }
}