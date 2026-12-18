"use client"

import { useId, useMemo, useRef, useState } from "react"

import { fa } from "@/lib/format"
import type { AdminDay, DesignCount, HourlyCount, ItemKindCount } from "@/lib/types"
import { cn } from "@/lib/utils"
import { hourTime, shortDay } from "@/components/admin/common"

// Hand-rolled SVG charts: dependency-light, RTL labels, Persian digits.
// Time always flows left (oldest) to right (newest) inside the plot, like
// every analytics tool; surrounding labels stay Persian RTL.

// Standard shadcn chart palette (chart-1..5 tokens, defined per admin
// theme in globals.css), so series colors follow light and dark mode.
const PRIMARY_SERIES = "var(--chart-1)"
const TEAL_SERIES = "var(--chart-2)"
const PALETTE = [PRIMARY_SERIES, TEAL_SERIES, "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"]

// ── Sparkline (stat cards) ──────────────────────────────────

export function Sparkline({ values, color = PRIMARY_SERIES, className }: { values: number[]; color?: string; className?: string }) {
  if (values.length < 2) return null
  const W = 160
  const H = 36
  const max = Math.max(1, ...values)
  const x = (i: number) => (i / (values.length - 1)) * (W - 4) + 2
  const y = (v: number) => H - 3 - (v / max) * (H - 8)
  const line = values.map((v, i) => `${x(i)},${y(v)}`).join(" ")
  const area = `${x(0)},${H} ${line} ${x(values.length - 1)},${H}`
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={cn("h-9 w-full", className)} preserveAspectRatio="none" aria-hidden="true">
      <polygon points={area} fill={color} opacity={0.14} />
      <polyline points={line} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r={2.6} fill={color} stroke="var(--card)" strokeWidth={1.2} />
    </svg>
  )
}

// ── Activity area chart (grafted from the default shadcn dashboard) ──
// Gradient areas for items + sofrehs, smooth curve, ۷/۱۴/۳۰ روز toggle,
// hover crosshair + tooltip. Y axis ticks step exactly 200 once the peak
// passes 200 (0, 200, 400, ... first multiple of 200 above the max);
// smaller peaks subdivide (50 / 10) so the plot stays readable.

function axisLabels<T>(rows: T[]) {
  const count = Math.min(5, rows.length)
  return Array.from({ length: count }, (_, i) =>
    rows[Math.round(i * (rows.length - 1) / Math.max(1, count - 1))],
  )
}

const RANGES = [
  { days: 7, label: "۷ روز" },
  { days: 14, label: "۱۴ روز" },
  { days: 30, label: "۳۰ روز" },
] as const

const TEAL = TEAL_SERIES

// Catmull-Rom spline as cubic beziers; control points clamped to the
// segment's y-range so the curve never dips below zero.
function smoothPath(points: { x: number; y: number }[]) {
  if (points.length < 2) return points.length ? `M ${points[0].x} ${points[0].y}` : ""
  let d = `M ${points[0].x} ${points[0].y}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[Math.min(points.length - 1, i + 2)]
    const lo = Math.min(p1.y, p2.y)
    const hi = Math.max(p1.y, p2.y)
    const clampY = (v: number) => Math.min(hi, Math.max(lo, v))
    const c1x = p1.x + (p2.x - p0.x) / 6
    const c1y = clampY(p1.y + (p2.y - p0.y) / 6)
    const c2x = p2.x - (p3.x - p1.x) / 6
    const c2y = clampY(p2.y - (p3.y - p1.y) / 6)
    d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`
  }
  return d
}

export function ActivityChart({
  series,
  height = 250,
  showRange = true,
}: {
  series: AdminDay[]
  height?: number
  showRange?: boolean
}) {
  const id = useId()
  const [range, setRange] = useState<number>(showRange ? 30 : series.length)
  const [hover, setHover] = useState<number | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  const data = useMemo(() => series.slice(-range), [series, range])
  if (data.length === 0) return <p className="text-sm text-muted-foreground">داده‌ای نیست.</p>

  const totalItems = data.reduce((n, d) => n + d.items, 0)
  const totalSofrehs = data.reduce((n, d) => n + d.sofrehs, 0)

  const W = 900
  const H = 300
  const pad = { top: 12, right: 8, bottom: 8, left: 0 }
  const plotW = W - pad.left - pad.right
  const plotH = H - pad.top - pad.bottom
  const peak = Math.max(1, ...data.map((d) => Math.max(d.items, d.sofrehs)))
  // Steps of 200 while that stays readable; coarsen past ~7 ticks so
  // labels never overlap once daily counts reach the thousands.
  const step =
    [10, 50, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000].find((s) => peak / s <= 7) ?? 100000
  const niceMax = Math.ceil(peak / step) * step
  const ticks = Array.from({ length: niceMax / step + 1 }, (_, i) => i * step)
  const x = (i: number) => pad.left + (data.length < 2 ? plotW / 2 : (i / (data.length - 1)) * plotW)
  const y = (v: number) => pad.top + plotH - (v / niceMax) * plotH
  const baseline = pad.top + plotH

  const itemPoints = data.map((d, i) => ({ x: x(i), y: y(d.items) }))
  const sofrehPoints = data.map((d, i) => ({ x: x(i), y: y(d.sofrehs) }))
  const area = (pts: { x: number; y: number }[]) =>
    pts.length ? `${smoothPath(pts)} L ${pts[pts.length - 1].x} ${baseline} L ${pts[0].x} ${baseline} Z` : ""

  function onMove(e: React.MouseEvent) {
    const rect = wrapRef.current?.getBoundingClientRect()
    if (!rect || data.length === 0) return
    const ratio = (e.clientX - rect.left) / rect.width
    const plotRatio = (ratio * W - pad.left) / plotW
    const idx = Math.round(plotRatio * (data.length - 1))
    setHover(Math.min(data.length - 1, Math.max(0, idx)))
  }

  const hoverDay = hover !== null ? data[hover] : null
  const labels = axisLabels(data)

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: PRIMARY_SERIES }} />
          چیدنی‌ها
          <span className="font-bold tabular-nums">{fa(totalItems)}</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: TEAL }} />
          سفره‌ها
          <span className="font-bold tabular-nums">{fa(totalSofrehs)}</span>
        </span>

        {showRange && (
          <div
            role="group"
            aria-label="بازه‌ی نمودار"
            className="ms-auto inline-flex w-fit items-center justify-center gap-0 rounded-lg bg-muted p-[3px] text-muted-foreground"
          >
            {RANGES.map((r) => (
              <button
                key={r.days}
                type="button"
                aria-pressed={range === r.days}
                onClick={() => {
                  setRange(r.days)
                  setHover(null)
                }}
                className={cn(
                  "inline-flex h-7 cursor-pointer items-center justify-center rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-[color,box-shadow] hover:text-foreground",
                  range === r.days && "bg-card font-bold text-gold shadow-sm",
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div
        ref={wrapRef}
        dir="ltr"
        className="relative ml-11 max-sm:max-h-44"
        style={{ height }}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" preserveAspectRatio="none" role="img" aria-label="نمودار فعالیت">
          <defs>
            <linearGradient id={id + "-items"} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={PRIMARY_SERIES} stopOpacity={0.3} />
              <stop offset="95%" stopColor={PRIMARY_SERIES} stopOpacity={0.01} />
            </linearGradient>
            <linearGradient id={id + "-sofrehs"} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={TEAL} stopOpacity={0.3} />
              <stop offset="95%" stopColor={TEAL} stopOpacity={0.01} />
            </linearGradient>
          </defs>
          {ticks.map((v) => (
            <line
              key={v}
              x1={pad.left}
              y1={y(v)}
              x2={W - pad.right}
              y2={y(v)}
              stroke="var(--border)"
              strokeDasharray="3 3"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path d={area(itemPoints)} fill={`url(#${id}-items)`} />
          <path d={area(sofrehPoints)} fill={`url(#${id}-sofrehs)`} />
          <path d={smoothPath(itemPoints)} fill="none" stroke={PRIMARY_SERIES} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          <path d={smoothPath(sofrehPoints)} fill="none" stroke={TEAL} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          {hover !== null && hoverDay && (
            <g>
              <line x1={x(hover)} y1={pad.top} x2={x(hover)} y2={baseline} stroke="var(--border)" vectorEffect="non-scaling-stroke" />
              <circle cx={x(hover)} cy={y(hoverDay.items)} r={5} fill={PRIMARY_SERIES} stroke="var(--background)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
              <circle cx={x(hover)} cy={y(hoverDay.sofrehs)} r={5} fill={TEAL} stroke="var(--background)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            </g>
          )}
        </svg>
        <div className="pointer-events-none absolute inset-y-0 -left-11 w-11 text-xs text-muted-foreground tabular-nums" data-y-ticks>
          {ticks.map((v) => (
            <span key={v} className="absolute right-2 -translate-y-1/2" style={{ top: `${(y(v) / H) * 100}%` }}>
              {fa(v)}
            </span>
          ))}
        </div>
        {hover !== null && hoverDay && (
          <div
            dir="rtl"
            className="pointer-events-none absolute top-2 z-10 grid w-40 items-start gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl"
            style={{
              left: `clamp(0px, calc(${(x(hover) / W) * 100}% - 5rem), 100% - 10rem)`,
            }}
          >
            <p className="font-medium">{shortDay(hoverDay.day)}</p>
            <div className="grid gap-1.5">
              <div className="flex w-full items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: PRIMARY_SERIES }} />
                <span className="text-muted-foreground">چیدنی‌ها</span>
                <span className="ms-auto font-medium tabular-nums">{fa(hoverDay.items)}</span>
              </div>
              <div className="flex w-full items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: TEAL }} />
                <span className="text-muted-foreground">سفره‌ها</span>
                <span className="ms-auto font-medium tabular-nums">{fa(hoverDay.sofrehs)}</span>
              </div>
            </div>
          </div>
        )}
      </div>
      <div dir="ltr" className="mt-2 ml-6 flex justify-between text-[11px] text-muted-foreground tabular-nums">
        {labels.map((d, i) => <span className={i % 2 && i !== labels.length - 1 ? "hidden sm:block" : ""} key={d.day}>{shortDay(d.day)}</span>)}
      </div>
    </div>
  )
}

// ── Donut (item kinds) ──────────────────────────────────────

export function DonutChart({ data, total }: { data: ItemKindCount[]; total: number }) {
  const [active, setActive] = useState<number | null>(null)
  if (data.length === 0 || total === 0) return <p className="text-sm text-muted-foreground">داده‌ای نیست.</p>

  const radius = 40
  const circumference = 2 * Math.PI * radius
  const strokeWidth = 13
  let offset = 0
  const shown = active !== null ? data[active] : null

  return (
    <div className="flex flex-col items-center gap-2 sm:flex-row xl:flex-col">
      <div className="relative shrink-0">
        <svg viewBox="0 0 100 100" className="size-36 -rotate-90">
          <circle cx="50" cy="50" r={radius} fill="none" stroke="currentColor" className="text-border/40" strokeWidth={strokeWidth} />
          {data.map((d, i) => {
            const dash = (d.n / total) * circumference
            const circle = (
              <circle
                key={d.kind}
                cx="50"
                cy="50"
                r={radius}
                fill="none"
                stroke={PALETTE[i % PALETTE.length]}
                strokeWidth={active === i ? strokeWidth + 3 : strokeWidth}
                strokeDasharray={`${Math.max(0, dash - 1.2)} ${circumference - dash + 1.2}`}
                strokeDashoffset={-offset}
                className="cursor-pointer transition-all duration-200"
                opacity={active === null || active === i ? 1 : 0.35}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
              >
                <title>{`${d.label}: ${fa(d.n)}`}</title>
              </circle>
            )
            offset += dash
            return circle
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <p className="text-xl leading-6 font-extrabold tabular-nums">{fa(shown ? shown.n : total)}</p>
            <p className="max-w-20 truncate text-[11px] text-muted-foreground">{shown ? shown.label : "چیدنی"}</p>
          </div>
        </div>
      </div>
      <ul className="max-h-[128px] w-full min-w-0 space-y-0.5 overflow-y-auto [scrollbar-width:thin]">
        {data.map((d, i) => (
          <li
            key={d.kind}
            onMouseEnter={() => setActive(i)}
            onMouseLeave={() => setActive(null)}
            className={cn("flex cursor-default items-center gap-2 rounded-md px-2 py-1 text-xs transition-colors", active === i && "bg-muted/60")}
          >
            <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: PALETTE[i % PALETTE.length] }} />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{d.label}</span>
            <span className="font-medium tabular-nums">{fa(d.n)}</span>
            <span className="w-9 text-end text-muted-foreground tabular-nums">{fa(Math.round((d.n / total) * 100))}٪</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ── Design popularity bars ──────────────────────────────────

export function DesignBars({ data, total }: { data: DesignCount[]; total: number }) {
  if (data.length === 0) return <p className="text-sm text-muted-foreground">داده‌ای نیست.</p>
  const max = Math.max(1, ...data.map((d) => d.n))
  return (
    <ul className="space-y-3">
      {data.map((d, i) => {
        const pct = total > 0 ? Math.round((d.n / total) * 100) : 0
        return (
          <li key={d.design}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
              <span className="font-medium">{d.design === "upload" ? "عکس دلخواه" : d.label}</span>
              <span className="text-muted-foreground tabular-nums">
                {fa(d.n)} سفره · {fa(pct)}٪
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted" dir="ltr">
              <div
                className="h-full rounded-full transition-[width] duration-500"
                style={{ width: `${Math.max(1.5, (d.n / max) * 100)}%`, background: PALETTE[i % PALETTE.length] }}
              />
            </div>
          </li>
        )
      })}
    </ul>
  )
}

// ── Hourly bars (clickable) ─────────────────────────────────

export function HourlyChart({
  data,
  selected,
  onSelect,
}: {
  data: HourlyCount[]
  selected?: number | null
  onSelect?: (hour: number) => void
}) {
  const [hover, setHover] = useState<number | null>(null)
  if (data.length === 0) return <p className="text-sm text-muted-foreground">داده‌ای نیست.</p>
  const max = Math.max(1, ...data.map((d) => d.n))
  const peak = data.reduce((a, d) => (d.n > a.n ? d : a), data[0])
  const shown = hover !== null ? data[hover] : selected !== null && selected !== undefined ? data[selected] : peak

  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {hover !== null || selected !== null && selected !== undefined ? "ساعت " + fa(shown.hour) : "شلوغ‌ترین ساعت " + fa(peak.hour)}
        </span>
        <span className="font-bold text-foreground tabular-nums">{fa(shown.n)} چیدنی</span>
      </div>
      <div dir="ltr" className="flex h-36 items-end gap-[3px] border-b border-border/70 pb-px" onMouseLeave={() => setHover(null)}>
        {data.map((d) => {
          const isSel = selected === d.hour
          const isPeak = d.hour === peak.hour && d.n > 0
          return (
            <button
              key={d.hour}
              type="button"
              title={`ساعت ${fa(d.hour)} · ${fa(d.n)} چیدنی`}
              aria-label={`ساعت ${fa(d.hour)} · ${fa(d.n)} چیدنی`}
              aria-pressed={isSel}
              onClick={() => onSelect?.(d.hour)}
              onMouseEnter={() => setHover(d.hour)}
              className={cn(
                "min-w-0 flex-1 rounded-t-[3px] transition-all duration-200",
                onSelect ? "cursor-pointer" : "cursor-default",
                d.n === 0
                  ? "bg-muted/50 hover:bg-muted"
                  : isSel
                    ? "bg-primary"
                    : isPeak
                      ? "bg-gold hover:bg-gold/85"
                      : "bg-gold/45 hover:bg-gold/80",
              )}
              style={{ height: d.n ? `${Math.max(3, (d.n / max) * 100)}%` : "2%" }}
            />
          )
        })}
      </div>
      <div dir="ltr" className="mt-1.5 flex text-[10px] text-muted-foreground/70">
        {data.map((d) => (
          <span key={d.hour} className="flex-1 text-center tabular-nums">
            {d.hour % 3 === 0 ? fa(d.hour) : ""}
          </span>
        ))}
      </div>
    </div>
  )
}

// ── Traffic chart (Umami pageviews + visitors) ──────────────
// Same hand-rolled style as ActivityChart; y ticks use 1/2/5 steps so
// small early numbers stay readable.

function niceStep(peak: number) {
  const target = Math.max(1, peak) / 4
  const pow = Math.pow(10, Math.floor(Math.log10(target)))
  for (const m of [1, 2, 5, 10]) if (target <= m * pow) return m * pow
  return 10 * pow
}

export function TrafficChart({
  series,
  unit,
  height = 220,
}: {
  series: { t: number; pageviews: number; visitors: number }[]
  unit: "hour" | "day"
  height?: number
}) {
  const [hover, setHover] = useState<number | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  if (series.length === 0) return <p className="text-sm text-muted-foreground">داده‌ای نیست.</p>

  const W = 900
  const H = 300
  const pad = { top: 12, right: 8, bottom: 8, left: 0 }
  const plotW = W - pad.left - pad.right
  const plotH = H - pad.top - pad.bottom
  const peak = Math.max(1, ...series.map((d) => Math.max(d.pageviews, d.visitors)))
  const step = niceStep(peak)
  const niceMax = Math.ceil(peak / step) * step
  const ticks = Array.from({ length: niceMax / step + 1 }, (_, i) => i * step)
  const x = (i: number) => pad.left + (series.length < 2 ? plotW / 2 : (i / (series.length - 1)) * plotW)
  const y = (v: number) => pad.top + plotH - (v / niceMax) * plotH
  const baseline = pad.top + plotH
  const pvPoints = series.map((d, i) => ({ x: x(i), y: y(d.pageviews) }))
  const vsPoints = series.map((d, i) => ({ x: x(i), y: y(d.visitors) }))
  const area = (pts: { x: number; y: number }[]) =>
    pts.length ? `${smoothPath(pts)} L ${pts[pts.length - 1].x} ${baseline} L ${pts[0].x} ${baseline} Z` : ""
  const labels = axisLabels(series)
  const bucketLabel = (t: number) => (unit === "hour" ? "ساعت " + hourTime(t) : shortDay(t))
  const hoverDay = hover !== null ? series[hover] : null

  function onMove(e: React.MouseEvent) {
    const rect = wrapRef.current?.getBoundingClientRect()
    if (!rect || series.length === 0) return
    const ratio = (e.clientX - rect.left) / rect.width
    const plotRatio = (ratio * W - pad.left) / plotW
    const idx = Math.round(plotRatio * (series.length - 1))
    setHover(Math.min(series.length - 1, Math.max(0, idx)))
  }

  return (
    <div>
      <div
        ref={wrapRef}
        dir="ltr"
        className="relative ml-11 max-sm:max-h-44"
        style={{ height }}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" preserveAspectRatio="none" role="img" aria-label="نمودار بازدید">
          <defs>
            <linearGradient id="admin-fill-pageviews" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={PRIMARY_SERIES} stopOpacity={0.3} />
              <stop offset="95%" stopColor={PRIMARY_SERIES} stopOpacity={0.01} />
            </linearGradient>
            <linearGradient id="admin-fill-visitors" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={TEAL} stopOpacity={0.3} />
              <stop offset="95%" stopColor={TEAL} stopOpacity={0.01} />
            </linearGradient>
          </defs>
          {ticks.map((v) => (
            <line
              key={v}
              x1={pad.left}
              y1={y(v)}
              x2={W - pad.right}
              y2={y(v)}
              stroke="var(--border)"
              strokeDasharray="3 3"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path d={area(pvPoints)} fill="url(#admin-fill-pageviews)" />
          <path d={area(vsPoints)} fill="url(#admin-fill-visitors)" />
          <path d={smoothPath(pvPoints)} fill="none" stroke={PRIMARY_SERIES} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          <path d={smoothPath(vsPoints)} fill="none" stroke={TEAL} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          {hover !== null && hoverDay && (
            <g>
              <line x1={x(hover)} y1={pad.top} x2={x(hover)} y2={baseline} stroke="var(--border)" vectorEffect="non-scaling-stroke" />
              <circle cx={x(hover)} cy={y(hoverDay.pageviews)} r={5} fill={PRIMARY_SERIES} stroke="var(--background)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
              <circle cx={x(hover)} cy={y(hoverDay.visitors)} r={5} fill={TEAL} stroke="var(--background)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            </g>
          )}
        </svg>
        <div className="pointer-events-none absolute inset-y-0 -left-11 w-11 text-xs text-muted-foreground tabular-nums" data-y-ticks>
          {ticks.map((v) => (
            <span key={v} className="absolute right-2 -translate-y-1/2" style={{ top: `${(y(v) / H) * 100}%` }}>
              {fa(v)}
            </span>
          ))}
        </div>
        {hover !== null && hoverDay && (
          <div
            dir="rtl"
            className="pointer-events-none absolute top-2 z-10 grid w-40 items-start gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl"
            style={{
              left: `clamp(0px, calc(${(x(hover) / W) * 100}% - 5rem), 100% - 10rem)`,
            }}
          >
            <p className="font-medium">{bucketLabel(hoverDay.t)}</p>
            <div className="grid gap-1.5">
              <div className="flex w-full items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: PRIMARY_SERIES }} />
                <span className="text-muted-foreground">بازدید صفحه</span>
                <span className="ms-auto font-medium tabular-nums">{fa(hoverDay.pageviews)}</span>
              </div>
              <div className="flex w-full items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: TEAL }} />
                <span className="text-muted-foreground">بازدیدکننده</span>
                <span className="ms-auto font-medium tabular-nums">{fa(hoverDay.visitors)}</span>
              </div>
            </div>
          </div>
        )}
      </div>
      <div dir="ltr" className="mt-2 ml-6 flex justify-between text-[11px] text-muted-foreground tabular-nums">
        {labels.map((d, i) => (
          <span key={d.t} className={i % 2 && i !== labels.length - 1 ? "hidden sm:block" : ""}>
            {unit === "hour" ? hourTime(d.t) : shortDay(d.t)}
          </span>
        ))}
      </div>
    </div>
  )
}
