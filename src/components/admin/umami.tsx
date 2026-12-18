"use client"

import { useEffect, useState } from "react"
import { BarChart3, ExternalLink } from "lucide-react"

import { fa } from "@/lib/format"
import { TrafficChart } from "@/components/admin/charts"
import { DeltaChip, ProgressBar, SectionCard } from "@/components/admin/primitives"
import type { UmamiMetric, UmamiRange, UmamiStats } from "@/lib/types"
import { cn } from "@/lib/utils"

// Umami traffic section of the admin summary. Data comes from
// /api/admin/umami after mount so the dashboard never waits on Umami;
// failures render a quiet unavailable state.

const RANGES: { id: UmamiRange; label: string }[] = [
  { id: "today", label: "امروز" },
  { id: "7", label: "۷ روز" },
  { id: "14", label: "۱۴ روز" },
  { id: "30", label: "۳۰ روز" },
]

function delta(now: number, prev: number, invert = false) {
  if (prev === 0) return now > 0 ? { dir: "up" as const, text: "تازه شروع شده" } : { dir: "flat" as const, text: "مثل دوره‌ی قبل" }
  const pct = Math.round(((now - prev) / prev) * 100)
  if (pct === 0) return { dir: "flat" as const, text: "مثل دوره‌ی قبل" }
  const good = invert ? pct < 0 : pct > 0
  return { dir: good ? ("up" as const) : ("down" as const), text: fa(Math.abs(pct)) + "٪ " + (pct > 0 ? "بیشتر" : "کمتر") + " از دوره‌ی قبل" }
}

const duration = (s: number) => (s >= 60 ? fa(Math.floor(s / 60)) + " دقیقه و " + fa(s % 60) + " ثانیه" : fa(s) + " ثانیه")

const DEVICES: Record<string, string> = { mobile: "موبایل", laptop: "لپ‌تاپ", desktop: "دسکتاپ", tablet: "تبلت" }
const BROWSERS: Record<string, string> = {
  chrome: "کروم",
  firefox: "فایرفاکس",
  safari: "سافاری",
  ios: "سافاری آیفون",
  edge: "اج",
  "edge-chromium": "اج",
  samsung: "سامسونگ",
  opera: "اپرا",
}

function pageLabel(path: string) {
  if (path === "/") return "صفحه‌ی اصلی"
  if (path === "/about") return "درباره"
  if (path === "/login") return "ورود"
  const owner = path.match(/^\/s\/[^/]+\/owner$/)
  if (owner) return "صفحه‌ی صاحب سفره"
  if (path.startsWith("/s/")) return "صفحه‌ی سفره"
  return path
}

function countryLabel(code: string) {
  try {
    return new Intl.DisplayNames(["fa"], { type: "region" }).of(code.toUpperCase()) ?? code
  } catch {
    return code
  }
}

function TopList({ title, rows, label, ltr = false }: { title: string; rows: UmamiMetric[]; label: (x: string) => string; ltr?: boolean }) {
  return (
    <div>
      <p className="mb-1 text-[13px] font-bold">{title}</p>
      {rows.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">داده‌ای نیست.</p>
      ) : (
        <ol className="space-y-1">
          {rows.map((r) => (
            <li key={r.x} className="rounded-lg px-2 py-1.5">
              <span className="flex items-baseline justify-between gap-3">
                <span dir={ltr ? "ltr" : undefined} className="min-w-0 truncate text-sm" title={r.x}>
                  {label(r.x)}
                </span>
                <span className="shrink-0 text-sm font-bold tabular-nums">{fa(r.y)}</span>
              </span>
              <ProgressBar value={r.y} max={rows[0].y} className="mt-1" />
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

export function UmamiSection() {
  const [range, setRange] = useState<UmamiRange>("today")
  const [data, setData] = useState<UmamiStats | null | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const ctl = new AbortController()
    // Keep the previous range on screen (dimmed) instead of flashing the
    // skeleton on every toggle; only the first load shows the skeleton.
    setLoading(true)
    fetch("/api/admin/umami?range=" + range, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (ctl.signal.aborted) return
        setData(body?.data ?? null)
        setLoading(false)
      })
      .catch(() => {
        if (ctl.signal.aborted) return
        setData(null)
        setLoading(false)
      })
    return () => {
      ctl.abort()
    }
  }, [range, attempt])

  const stats = data
    ? [
        { label: "بازدیدکننده", value: fa(data.visitors), chip: delta(data.visitors, data.prev.visitors) },
        { label: "بازدید صفحه", value: fa(data.pageviews), chip: delta(data.pageviews, data.prev.pageviews) },
        { label: "نشست", value: fa(data.visits), chip: delta(data.visits, data.prev.visits) },
        { label: "نرخ پرش", value: fa(data.bounceRate) + "٪", chip: delta(data.bounceRate, data.prev.bounceRate, true) },
        { label: "میانگین زمان نشست", value: duration(data.avgTime), chip: delta(data.avgTime, data.prev.avgTime) },
      ]
    : []

  return (
    <SectionCard
      title="آمار بازدید"
      description="بازدیدهای سایت از اومامی"
      action={
        <span className="flex items-center gap-2">
          {data?.active != null && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-gold/30 bg-gold/10 px-2.5 py-1.5 text-xs font-bold text-gold">
              <span className="size-2 animate-pulse rounded-full bg-gold" />
              {fa(data.active)} نفر آنلاین
            </span>
          )}
          <a
            href="https://umami.okcomp.ir"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:text-gold"
          >
            داشبورد کامل
            <ExternalLink className="size-3.5" />
          </a>
        </span>
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="group" aria-label="بازه‌ی آمار" className="inline-flex w-fit items-center justify-center gap-0 rounded-lg bg-muted p-[3px] text-muted-foreground">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={range === r.id}
              onClick={() => setRange(r.id)}
              className={cn(
                "inline-flex h-7 cursor-pointer items-center justify-center rounded-md px-2.5 text-sm font-medium whitespace-nowrap transition-[color,box-shadow] hover:text-foreground",
                range === r.id && "bg-background text-foreground shadow-sm",
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs">
          <span className="size-2.5 rounded-[3px] bg-(--chart-1)" /> بازدید صفحه
        </span>
        <span className="inline-flex items-center gap-1.5 text-xs">
          <span className="size-2.5 rounded-[3px] bg-(--chart-2)" /> بازدیدکننده
        </span>
      </div>

      {data === undefined ? (
        <div className="space-y-3" aria-label="در حال بارگذاری آمار">
          <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 md:grid-cols-5">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="h-20 animate-pulse rounded-xl bg-muted/60" />
            ))}
          </div>
          <div className="h-56 animate-pulse rounded-xl bg-muted/60" />
        </div>
      ) : data === null ? (
        <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <BarChart3 className="size-5" />
          آمار در دسترس نیست.
          <button type="button" onClick={() => setAttempt((a) => a + 1)} className="font-bold text-gold hover:underline">
            دوباره تلاش کن
          </button>
        </p>
      ) : (
        <div className={cn("transition-opacity duration-200", loading && "pointer-events-none opacity-50")}>
          <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 md:grid-cols-5">
            {stats.map((s) => (
              <div key={s.label} className="rounded-xl border bg-muted/30 px-3.5 py-3">
                <p className="truncate text-[13px] font-medium text-muted-foreground">{s.label}</p>
                <p className="mt-1 text-[22px] leading-7 font-extrabold tabular-nums">{s.value}</p>
                <div className="mt-1.5">
                  <DeltaChip {...s.chip} />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5">
            <TrafficChart series={data.series} unit={range === "today" ? "hour" : "day"} />
          </div>

          <div className="mt-6 grid gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-5">
            <TopList title="صفحات برتر" rows={data.pages} label={pageLabel} />
            <TopList title="ارجاع‌دهنده‌ها" rows={data.referrers} label={(x) => x || "مستقیم"} ltr />
            <TopList title="دستگاه‌ها" rows={data.devices} label={(x) => DEVICES[x] ?? x} />
            <TopList title="مرورگرها" rows={data.browsers} label={(x) => BROWSERS[x] ?? x} />
            <TopList title="کشورها" rows={data.countries} label={countryLabel} />
          </div>
        </div>
      )}
    </SectionCard>
  )
}
