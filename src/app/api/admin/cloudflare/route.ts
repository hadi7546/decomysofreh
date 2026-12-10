import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import { hasAdminSession } from "@/lib/db"
import { ADMIN_COOKIE } from "@/lib/admin"

export const dynamic = "force-dynamic"

// Proxies Cloudflare GraphQL Analytics API.
// Requires CLOUDFLARE_API_TOKEN (with Analytics:Read) and CLOUDFLARE_ZONE_ID env vars.
export async function GET() {
  if (!(await hasAdminSession((await cookies()).get(ADMIN_COOKIE)?.value))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const token = process.env.CLOUDFLARE_API_TOKEN
  const zoneId = process.env.CLOUDFLARE_ZONE_ID

  if (!token || !zoneId) {
    return NextResponse.json({ error: "cloudflare not configured" }, { status: 400 })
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