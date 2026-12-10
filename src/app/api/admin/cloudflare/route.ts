import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import { ADMIN_COOKIE } from "@/lib/admin"
import { hasAdminSession, setSetting } from "@/lib/db"
import { cfAccessToken } from "./auth/route"

export const dynamic = "force-dynamic"

// Proxies Cloudflare GraphQL Analytics API using OAuth tokens.
// Requires CLOUDFLARE_CLIENT_ID, CLOUDFLARE_CLIENT_SECRET, CLOUDFLARE_REDIRECT_URI,
// and CLOUDFLARE_ZONE_ID env vars. Admin must connect via OAuth first.
export async function GET() {
  if (!(await hasAdminSession((await cookies()).get(ADMIN_COOKIE)?.value))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const zoneId = process.env.CLOUDFLARE_ZONE_ID
  if (!zoneId) {
    return NextResponse.json({ error: "CLOUDFLARE_ZONE_ID not set" }, { status: 400 })
  }

  const token = await cfAccessToken()
  if (!token) {
    return NextResponse.json({ error: "not_connected" }, { status: 401 })
  }

  // last 7 days
  const since = new Date(Date.now() - 7 * 86400_000).toISOString().split("T")[0]

  const query = `
    query {
      viewer {
        zones(filter: { zoneTag: "${zoneId}" }) {
          httpRequests1dGroups(
            limit: 7
            filter: { date_geq: "${since}" }
            orderBy: [date_ASC]
          ) {
            dimensions { date }
            sum { requests pageViews bytes threats }
            uniq { uniques }
          }
        }
      }
    }
  `

  try {
    const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query }),
    })

    if (!res.ok) {
      const err = await res.text().catch(() => "unknown")
      return NextResponse.json({ error: `Cloudflare API returned ${res.status}: ${err}` }, { status: 502 })
    }

    const json = await res.json()

    if (json.errors) {
      return NextResponse.json({ error: json.errors.map((e: { message: string }) => e.message).join("; ") }, { status: 502 })
    }

    const groups = json.data?.viewer?.zones?.[0]?.httpRequests1dGroups ?? []

    const series = groups.map((g: { dimensions: { date: string }; sum: { requests: number; pageViews: number; bytes: number; threats: number }; uniq: { uniques: number } }) => ({
      date: g.dimensions.date,
      requests: g.sum.requests,
      pageViews: g.sum.pageViews,
      bytes: g.sum.bytes,
      threats: g.sum.threats,
      uniqueVisitors: g.uniq.uniques,
    }))

    return NextResponse.json({ series })
  } catch (e) {
    return NextResponse.json({ error: `Cloudflare fetch failed: ${String(e)}` }, { status: 502 })
  }
}

// POST /api/admin/cloudflare — disconnect (clears stored OAuth tokens)
export async function POST() {
  if (!(await hasAdminSession((await cookies()).get(ADMIN_COOKIE)?.value))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  setSetting("cf_access_token", "")
  setSetting("cf_refresh_token", "")
  setSetting("cf_expires_at", "0")

  return NextResponse.json({ ok: true })
}