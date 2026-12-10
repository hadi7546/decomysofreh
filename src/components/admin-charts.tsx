"use client"

import { useEffect, useState } from "react"

import { fa } from "@/components/sofreh"
import type { DesignCount, HourlyCount, ItemKindCount } from "@/lib/db"

// ── shared palette ─────────────────────────────────────────

const COLORS = ["#f59e0b", "#ef4444", "#10b981", "#3b82f6", "#8b5cf6", "#f97316", "#14b8a6", "#ec4899", "#84cc16", "#06b6d4", "#a855f7", "#64748b", "#e11d48", "#22d3ee", "#a3e635", "#fbbf24"]

// ── Donut chart (item types) ───────────────────────────────

export function DonutChart({ data, total }: { data: ItemKindCount[]; total: number }) {
  if (data.length === 0) return <p className="text-sm text-muted-foreground">داده‌ای نیست.</p>

  const radius = 36
  const circumference = 2 * Math.PI * radius
  const strokeWidth = 11

  let offset = 0

  return (
    <div className="flex flex-wrap items-center gap-5">
      <svg viewBox="0 0 100 100" className="h-28 w-28 shrink-0 -rotate-90">
        {/* background ring */}
        <circle cx="50" cy="50" r={radius} fill="none" stroke="currentColor" className="text-border/40" strokeWidth={strokeWidth} />
        {data.map((d, i) => {
          const pct = d.n / total
          const dash = pct * circumference
          const circle = (
            <circle
              key={i}
              cx="50" cy="50" r={radius}
              fill="none"
              stroke={COLORS[i % COLORS.length]}
              strokeWidth={strokeWidth}
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-offset}
              strokeLinecap="butt"
              className="transition hover:opacity-80"
            >
              <title>{d.label}: {fa(d.n)}</title>
            </circle>
          )
          offset += dash
          return circle
        })}
        {/* center label */}
        <text x="50" y="50" textAnchor="middle" dominantBaseline="central" className="fill-foreground text-[9px] font-bold" style={{ transform: "rotate(90deg)", transformOrigin: "50px 50px" }}>
          {fa(total)}
        </text>
      </svg>
      <div className="min-w-0 space-y-1">
        {data.map((d, i) => (
          <div key={d.kind} className="flex items-center gap-2 text-xs">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
            <span className="truncate text-muted-foreground">{d.label}</span>
            <span className="tabular-nums font-medium">{fa(d.n)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Horizontal bar chart (design popularity) ───────────────

export function DesignBars({ data, total }: { data: DesignCount[]; total: number }) {
  if (data.length === 0) return <p className="text-sm text-muted-foreground">داده‌ای نیست.</p>
  const max = data[0].n

  return (
    <div className="space-y-2.5">
      {data.map((d, i) => {
        const pct = Math.round((d.n / total) * 100)
        return (
          <div key={d.design} className="flex items-center gap-2.5 text-xs">
            <span className="w-18 shrink-0 truncate text-muted-foreground">{d.label}</span>
            <div className="flex-1 h-5 rounded-sm bg-muted overflow-hidden" dir="ltr">
              <div
                className="h-full rounded-sm transition-all"
                style={{ width: `${(d.n / max) * 100}%`, background: COLORS[i % COLORS.length], opacity: 0.7 }}
              />
            </div>
            <span className="w-7 shrink-0 text-end tabular-nums font-medium">{fa(d.n)}</span>
            <span className="w-7 shrink-0 text-end tabular-nums text-muted-foreground/70">{fa(pct)}٪</span>
          </div>
        )
      })}
    </div>
  )
}

// ── Hourly bar chart ───────────────────────────────────────

const hourLabel = (h: number) => {
  const even = h % 3 === 0
  return even ? fa(h) : ""
}

export function HourlyChart({ data }: { data: HourlyCount[] }) {
  if (data.length === 0) return <p className="text-sm text-muted-foreground">داده‌ای نیست.</p>
  const max = Math.max(1, ...data.map((d) => d.n))
  const total = data.reduce((s, d) => s + d.n, 0)

  return (
    <div>
      <div dir="ltr" className="flex h-24 items-end gap-px">
        {data.map((d) => (
          <div key={d.hour} className="relative flex flex-1 flex-col justify-end" style={{ height: "100%" }}>
            <div
              title={`ساعت ${fa(d.hour)} · ${fa(d.n)} چیدنی`}
              className="w-full rounded-t-[2px] bg-gold/50 hover:bg-gold transition-colors cursor-default"
              style={{ height: d.n ? `${Math.max(2, (d.n / max) * 100)}%` : "0%" }}
            />
          </div>
        ))}
      </div>
      <div dir="ltr" className="mt-1 flex text-[10px] text-muted-foreground/60">
        {data.map((d) => (
          <span key={d.hour} className="flex-1 text-center tabular-nums">
            {hourLabel(d.hour)}
          </span>
        ))}
      </div>
      <p className="mt-1 text-center text-[11px] text-muted-foreground">
        مجموع {fa(total)} چیدنی در شبانه‌روز (به وقت تهران)
      </p>
    </div>
  )
}

// ── Cloudflare Analytics ───────────────────────────────────

export type CloudflareZone = {
  tag: string
  name: string
}

export type CloudflareSeries = {
  date: string
  requests: number
  pageViews: number
  bytes: number
  threats: number
  uniqueVisitors: number
}

export function CloudflareSection({ enabled, zoneName }: { enabled: boolean; zoneName?: string }) {
  if (!enabled) {
    return (
      <section className="mt-8 rounded-2xl border bg-card p-4">
        <h2 className="text-lg font-bold">تحلیل کلودفلر</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          برای فعال‌سازی تحلیل ترافیک کلودفلر، این متغیرهای محیطی را تنظیم کن:
        </p>
        <ul className="mt-2 list-inside list-disc space-y-0.5 text-xs text-muted-foreground/80">
          <li><code className="rounded bg-muted px-1 py-0.5">CLOUDFLARE_CLIENT_ID</code></li>
          <li><code className="rounded bg-muted px-1 py-0.5">CLOUDFLARE_CLIENT_SECRET</code></li>
          <li><code className="rounded bg-muted px-1 py-0.5">CLOUDFLARE_REDIRECT_URI</code></li>
          <li><code className="rounded bg-muted px-1 py-0.5">CLOUDFLARE_ZONE_ID</code></li>
        </ul>
        <p className="mt-2 text-xs text-muted-foreground/70">
          یک OAuth app در داشبورد کلودفلر بساز. Redirect URI باید{" "}
          <code className="rounded bg-muted px-1 py-0.5">/api/admin/cloudflare/callback</code> باشه.
        </p>
      </section>
    )
  }

  return <CloudflareChart zoneName={zoneName} />
}

function CloudflareChart({ zoneName }: { zoneName?: string }) {
  const [data, setData] = useState<CloudflareSeries[] | null>(null)
  const [error, setError] = useState("")
  const [notConnected, setNotConnected] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)

  useEffect(() => {
    fetch("/api/admin/cloudflare")
      .then(async (r) => {
        const j = await r.json()
        if (j.error === "not_connected") {
          setNotConnected(true)
          return
        }
        if (!r.ok || j.error) throw new Error(j.error ?? "failed")
        setData(j.series ?? [])
      })
      .catch((e) => setError(String(e)))
  }, [])

  function connect() {
    setConnecting(true)
    window.location.href = "/api/admin/cloudflare/auth"
  }

  async function disconnect() {
    setDisconnecting(true)
    const res = await fetch("/api/admin/cloudflare", { method: "POST" }).catch(() => null)
    setDisconnecting(false)
    if (res?.ok) {
      setData(null)
      setNotConnected(true)
    }
  }

  if (notConnected) {
    return (
      <section className="mt-8 rounded-2xl border bg-card p-4">
        <h2 className="text-lg font-bold">تحلیل کلودفلر {zoneName ? `· ${zoneName}` : ""}</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          برای دیدن آمار ترافیک، اول باید حساب کلودفلرت رو وصل کنی.
        </p>
        <button
          onClick={connect}
          disabled={connecting}
          className="mt-3 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
        >
          {connecting ? "در حال اتصال..." : "اتصال به کلودفلر"}
        </button>
      </section>
    )
  }

  const maxReqs = data ? Math.max(1, ...data.map((d) => d.requests)) : 1
  const totalReqs = data ? data.reduce((s, d) => s + d.requests, 0) : 0
  const totalViews = data ? data.reduce((s, d) => s + d.pageViews, 0) : 0
  const totalVisitors = data ? data.reduce((s, d) => s + d.uniqueVisitors, 0) : 0
  const totalBytes = data ? data.reduce((s, d) => s + d.bytes, 0) : 0
  const totalThreats = data ? data.reduce((s, d) => s + d.threats, 0) : 0

  const shortDate = (d: string) => {
    const [y, m, day] = d.split("-")
    return `${fa(+day)} ${new Intl.DateTimeFormat("fa-IR", { month: "short" }).format(new Date(+y, +m - 1))}`
  }

  const bytesLabel = (b: number) => {
    if (b < 1024) return fa(b) + " B"
    if (b < 1024 * 1024) return fa(Math.round(b / 1024)) + " KB"
    if (b < 1024 * 1024 * 1024) return fa(Math.round(b / (1024 * 1024))) + " MB"
    return fa(parseFloat((b / (1024 * 1024 * 1024)).toFixed(1))) + " GB"
  }

  return (
    <section className="mt-8 rounded-2xl border bg-card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">تحلیل کلودفلر {zoneName ? `· ${zoneName}` : ""}</h2>
        <div className="flex items-center gap-2">
          <button
            onClick={disconnect}
            disabled={disconnecting}
            className="text-[11px] text-muted-foreground hover:text-destructive transition-colors disabled:opacity-50"
          >
            {disconnecting ? "..." : "قطع اتصال"}
          </button>
          <span className="text-xs text-muted-foreground">هفت روز اخیر</span>
        </div>
      </div>

      {error && <p className="mt-3 text-sm text-destructive">{error}</p>}

      {data && !error && (
        <>
          {/* summary tiles */}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              ["درخواست", totalReqs, ""],
              ["بازدید صفحه", totalViews, ""],
              ["بازدیدکننده یکتا", totalVisitors, ""],
              ["پهنای باند", totalBytes, bytesLabel(totalBytes)],
              ["تهدید", totalThreats, totalThreats > 0 ? "text-red-500" : ""],
            ].map(([label, value, extra]) => (
              <div key={label} className="rounded-xl border bg-muted/40 px-3 py-2.5">
                <p className={`text-lg font-extrabold tabular-nums ${extra}`}>{typeof value === "number" ? fa(value) : extra}</p>
                <p className="text-[11px] text-muted-foreground">{label}</p>
              </div>
            ))}
          </div>

          {/* bar chart */}
          <div dir="ltr" className="mt-5 flex h-28 items-end gap-1.5 border-b border-border/50 pb-px">
            {data.map((d) => (
              <div
                key={d.date}
                title={shortDate(d.date) + " · " + fa(d.requests) + " درخواست"}
                className="flex flex-1 flex-col justify-end"
              >
                <div
                  className="w-full rounded-t-sm bg-blue-500/50 hover:bg-blue-500 transition-colors"
                  style={{ height: `${(d.requests / maxReqs) * 100}%`, minHeight: d.requests ? 3 : 0 }}
                />
              </div>
            ))}
          </div>
          <div dir="ltr" className="mt-1 flex justify-between text-[11px] text-muted-foreground tabular-nums">
            <span>{shortDate(data[0].date)}</span>
            <span>{shortDate(data[data.length - 1].date)}</span>
          </div>

          {/* detail table */}
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-muted-foreground">
                  <td className="py-1.5 text-start">تاریخ</td>
                  <td className="py-1.5 text-end tabular-nums">درخواست</td>
                  <td className="py-1.5 text-end tabular-nums hidden sm:table-cell">بازدید</td>
                  <td className="py-1.5 text-end tabular-nums hidden sm:table-cell">یکتا</td>
                  <td className="py-1.5 text-end tabular-nums hidden md:table-cell">پهنای باند</td>
                  <td className="py-1.5 text-end tabular-nums">تهدید</td>
                </tr>
              </thead>
              <tbody>
                {[...data].reverse().map((d) => (
                  <tr key={d.date} className="border-b border-border/30">
                    <td className="py-1.5">{shortDate(d.date)}</td>
                    <td className="py-1.5 text-end tabular-nums font-medium">{fa(d.requests)}</td>
                    <td className="py-1.5 text-end tabular-nums hidden sm:table-cell">{fa(d.pageViews)}</td>
                    <td className="py-1.5 text-end tabular-nums hidden sm:table-cell">{fa(d.uniqueVisitors)}</td>
                    <td className="py-1.5 text-end tabular-nums hidden md:table-cell">{bytesLabel(d.bytes)}</td>
                    <td className={`py-1.5 text-end tabular-nums ${d.threats > 0 ? "text-red-500" : ""}`}>{fa(d.threats)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {!data && !error && <p className="mt-3 text-sm text-muted-foreground">در حال دریافت از Cloudflare...</p>}
    </section>
  )
}