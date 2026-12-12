// Server-side Umami stats for the admin dashboard.
//
// Auth: a read-only share link for this one website (created in Umami's DB,
// slug in UMAMI_SHARE_SLUG). GET /api/share/<slug> mints a share token;
// stats calls send it as x-umami-share-token plus the x-umami-share-context
// header Umami 3.x requires. No Umami password lives in the app, and the
// token can only read this website's stats. Everything is best-effort:
// any failure returns null and the dashboard shows «آمار در دسترس نیست»
// instead of breaking or slowing down.

export type UmamiRange = "today" | "7" | "14" | "30"

export interface UmamiMetric {
  x: string
  y: number
}

export interface UmamiPoint {
  t: number // bucket start, epoch ms
  pageviews: number
  visitors: number
}

export interface UmamiStats {
  range: UmamiRange
  visitors: number
  pageviews: number
  visits: number
  bounces: number
  bounceRate: number // 0-100
  avgTime: number // seconds per visit
  prev: { visitors: number; pageviews: number; visits: number; bounceRate: number; avgTime: number }
  series: UmamiPoint[]
  pages: UmamiMetric[]
  referrers: UmamiMetric[]
  devices: UmamiMetric[]
  browsers: UmamiMetric[]
  countries: UmamiMetric[]
  active: number | null
}

const BASE = (process.env.UMAMI_URL ?? "https://umami.okcomp.ir").replace(/\/+$/, "")
const WEBSITE_ID = process.env.UMAMI_WEBSITE_ID ?? "5bcb4c6c-78c9-43e4-8dfe-b404916d836f"
const SHARE_SLUG = process.env.UMAMI_SHARE_SLUG ?? ""
const TIMEOUT_MS = 3000
const CACHE_MS = 60_000
// Iran has no DST since 2022; fixed +03:30 keeps day buckets aligned with
// the Tehran wall-clock strings Umami returns.
const TEHRAN_OFFSET = 3.5 * 3600_000
const DAY_MS = 86400_000

let tokenCache: { token: string; at: number } | null = null
let tokenInflight: Promise<string | null> | null = null
const statsCache = new Map<UmamiRange, { at: number; data: UmamiStats }>()

async function shareToken(force = false): Promise<string | null> {
  if (!SHARE_SLUG) return null
  if (!force && tokenCache && Date.now() - tokenCache.at < 3600_000) return tokenCache.token
  if (!force && tokenInflight) return tokenInflight
  tokenInflight = mintToken()
  try {
    return await tokenInflight
  } finally {
    tokenInflight = null
  }
}

async function mintToken(): Promise<string | null> {
  try {
    const res = await fetch(`${BASE}/api/share/${encodeURIComponent(SHARE_SLUG)}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    })
    if (!res.ok) return null
    const body = (await res.json()) as { token?: string }
    if (!body.token) return null
    tokenCache = { token: body.token, at: Date.now() }
    return body.token
  } catch {
    return null
  }
}

async function api<T>(path: string): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await shareToken(attempt > 0)
    if (!token) return null
    try {
      const res = await fetch(`${BASE}/api/websites/${WEBSITE_ID}${path}`, {
        headers: { "x-umami-share-token": token, "x-umami-share-context": "1" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      })
      if (res.status === 401 && attempt === 0) continue // stale token, remint once
      if (!res.ok) return null
      return (await res.json()) as T
    } catch {
      return null
    }
  }
  return null
}

interface RawStats {
  pageviews: number
  visitors: number
  visits: number
  bounces: number
  totaltime: number
  comparison?: { pageviews: number; visitors: number; visits: number; bounces: number; totaltime: number }
}

const rate = (bounces: number, visits: number) => (visits > 0 ? Math.round((bounces / visits) * 100) : 0)
const avg = (totaltime: number, visits: number) => (visits > 0 ? Math.round(totaltime / visits) : 0)

// Tehran midnight (epoch ms) for the day containing `now`.
function tehranMidnight(now: number) {
  return Math.floor((now + TEHRAN_OFFSET) / DAY_MS) * DAY_MS - TEHRAN_OFFSET
}

// Umami returns bucket starts as Tehran wall-clock strings ("2026-12-12 16:00:00").
function bucketEpoch(x: string) {
  return Date.parse(x.replace(" ", "T") + "+03:30")
}

export async function umamiStats(range: UmamiRange): Promise<UmamiStats | null> {
  const hit = statsCache.get(range)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data
  if (!SHARE_SLUG) return null

  const now = Date.now()
  const midnight = tehranMidnight(now)
  const days = range === "today" ? 1 : Number(range)
  const start = midnight - (days - 1) * DAY_MS
  const unit = range === "today" ? "hour" : "day"
  const q = `startAt=${start}&endAt=${now}`

  const [stats, series, pages, referrers, devices, browsers, countries, active] = await Promise.all([
    api<RawStats>(`/stats?${q}`),
    api<{ pageviews: UmamiMetric[]; sessions: UmamiMetric[] }>(`/pageviews?${q}&unit=${unit}&timezone=Asia%2FTehran`),
    api<UmamiMetric[]>(`/metrics?${q}&type=path&limit=5`),
    api<UmamiMetric[]>(`/metrics?${q}&type=referrer&limit=5`),
    api<UmamiMetric[]>(`/metrics?${q}&type=device&limit=5`),
    api<UmamiMetric[]>(`/metrics?${q}&type=browser&limit=5`),
    api<UmamiMetric[]>(`/metrics?${q}&type=country&limit=5`),
    api<{ visitors: number }>(`/active`),
  ])
  if (!stats) return null

  // Fill empty buckets so the chart spans the whole range.
  const step = unit === "hour" ? 3600_000 : DAY_MS
  const buckets = unit === "hour" ? Math.floor((now - start) / step) + 1 : days
  const pv = new Map((series?.pageviews ?? []).map((p) => [bucketEpoch(p.x), p.y]))
  const vs = new Map((series?.sessions ?? []).map((p) => [bucketEpoch(p.x), p.y]))
  const points: UmamiPoint[] = Array.from({ length: buckets }, (_, i) => {
    const t = start + i * step
    return { t, pageviews: pv.get(t) ?? 0, visitors: vs.get(t) ?? 0 }
  })

  const prev = stats.comparison ?? { pageviews: 0, visitors: 0, visits: 0, bounces: 0, totaltime: 0 }
  const data: UmamiStats = {
    range,
    visitors: stats.visitors,
    pageviews: stats.pageviews,
    visits: stats.visits,
    bounces: stats.bounces,
    bounceRate: rate(stats.bounces, stats.visits),
    avgTime: avg(stats.totaltime, stats.visits),
    prev: {
      visitors: prev.visitors,
      pageviews: prev.pageviews,
      visits: prev.visits,
      bounceRate: rate(prev.bounces, prev.visits),
      avgTime: avg(prev.totaltime, prev.visits),
    },
    series: points,
    pages: pages ?? [],
    referrers: referrers ?? [],
    devices: devices ?? [],
    browsers: browsers ?? [],
    countries: countries ?? [],
    active: active?.visitors ?? null,
  }
  statsCache.set(range, { at: Date.now(), data })
  return data
}
