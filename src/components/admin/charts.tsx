"use client"

import { useMemo, useRef, useState } from "react"

import { fa } from "@/components/sofreh"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { AdminDay } from "@/lib/db"
import { cn } from "@/lib/utils"
import { shortDay } from "@/components/admin/common"

const RANGES = [
  { days: 7, label: "۷ روز" },
  { days: 14, label: "۱۴ روز" },
  { days: 30, label: "۳۰ روز" },
] as const

// Catmull-Rom spline as cubic beziers, like recharts' monotone-ish curve.
function smoothPath(points: { x: number; y: number }[]) {
  if (points.length < 2) return points.length ? `M ${points[0].x} ${points[0].y}` : ""
  let d = `M ${points[0].x} ${points[0].y}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[Math.min(points.length - 1, i + 2)]
    const c1x = p1.x + (p2.x - p0.x) / 6
    const c1y = p1.y + (p2.y - p0.y) / 6
    const c2x = p2.x - (p3.x - p1.x) / 6
    const c2y = p2.y - (p3.y - p1.y) / 6
    d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`
  }
  return d
}

export function ChartAreaInteractive({
  series,
  title = "نمودار فعالیت",
  showRange = true,
}: {
  series: AdminDay[]
  title?: string
  showRange?: boolean
}) {
  const [range, setRange] = useState<number>(showRange ? 30 : series.length)
  const [hover, setHover] = useState<number | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  const data = useMemo(() => series.slice(-range), [series, range])
  const totalItems = data.reduce((n, d) => n + d.items, 0)
  const totalSofrehs = data.reduce((n, d) => n + d.sofrehs, 0)

  const W = 900
  const H = 300
  const pad = { top: 12, right: 12, bottom: 8, left: 44 }
  const plotW = W - pad.left - pad.right
  const plotH = H - pad.top - pad.bottom
  const yMax = Math.max(1, ...data.map((d) => Math.max(d.items, d.sofrehs)))
  const niceMax = yMax <= 5 ? 5 : yMax <= 10 ? 10 : Math.ceil(yMax / 5) * 5
  const x = (i: number) => pad.left + (data.length < 2 ? plotW / 2 : (i / (data.length - 1)) * plotW)
  const y = (v: number) => pad.top + plotH - (v / niceMax) * plotH

  const itemPoints = data.map((d, i) => ({ x: x(i), y: y(d.items) }))
  const sofrehPoints = data.map((d, i) => ({ x: x(i), y: y(d.sofrehs) }))
  const baseline = pad.top + plotH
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
  const labelEvery = data.length > 14 ? 5 : data.length > 7 ? 2 : 1

  return (
    <Card className="@container/card">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          <span className="hidden @[540px]/card:block">
            {fa(totalItems)} چیدنی و {fa(totalSofrehs)} سفره در {fa(data.length)} روز اخیر
          </span>
          <span className="@[540px]/card:hidden">{fa(data.length)} روز اخیر</span>
        </CardDescription>
        {showRange && (
          <CardAction>
            <div
              role="group"
              aria-label="بازه‌ی نمودار"
              className="inline-flex w-fit items-center justify-center gap-0 rounded-lg bg-muted p-[3px] text-muted-foreground"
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
                    "inline-flex h-7 cursor-pointer items-center justify-center rounded-md px-2.5 text-sm font-medium whitespace-nowrap transition-[color,box-shadow] hover:text-foreground",
                    range === r.days && "bg-background text-foreground shadow-sm dark:bg-input/30",
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="px-2 pt-4 sm:px-6 sm:pt-6">
        <div
          ref={wrapRef}
          dir="ltr"
          className="relative aspect-auto h-[250px] w-full"
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        >
          <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" preserveAspectRatio="none" role="img" aria-label={title}>
            <defs>
              <linearGradient id="fillItems" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.8} />
                <stop offset="95%" stopColor="var(--primary)" stopOpacity={0.1} />
              </linearGradient>
              <linearGradient id="fillSofrehs" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--chart-2)" stopOpacity={0.8} />
                <stop offset="95%" stopColor="var(--chart-2)" stopOpacity={0.1} />
              </linearGradient>
            </defs>
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <g key={f}>
                <line
                  x1={pad.left}
                  y1={y(niceMax * f)}
                  x2={W - pad.right}
                  y2={y(niceMax * f)}
                  stroke="var(--border)"
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            ))}
            <path d={area(itemPoints)} fill="url(#fillItems)" />
            <path d={area(sofrehPoints)} fill="url(#fillSofrehs)" />
            <path d={smoothPath(itemPoints)} fill="none" stroke="var(--primary)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            <path d={smoothPath(sofrehPoints)} fill="none" stroke="var(--chart-2)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            <div className="pointer-events-none absolute inset-y-0 left-0 w-10 text-xs text-muted-foreground tabular-nums">
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <span key={f} className="absolute right-2 -translate-y-1/2" style={{ top: `${(y(niceMax * f) / H) * 100}%` }}>
                {fa(Math.round(niceMax * f))}
              </span>
            ))}
          </div>
          {hover !== null && hoverDay && (
              <g>
                <line
                  x1={x(hover)}
                  y1={pad.top}
                  x2={x(hover)}
                  y2={baseline}
                  stroke="var(--border)"
                  vectorEffect="non-scaling-stroke"
                />
                <circle cx={x(hover)} cy={y(hoverDay.items)} r={5} fill="var(--primary)" stroke="var(--background)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
                <circle cx={x(hover)} cy={y(hoverDay.sofrehs)} r={5} fill="var(--chart-2)" stroke="var(--background)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
              </g>
            )}
          </svg>
          <div className="pointer-events-none absolute inset-y-0 left-0 w-10 text-xs text-muted-foreground tabular-nums">
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <span key={f} className="absolute right-2 -translate-y-1/2" style={{ top: `${(y(niceMax * f) / H) * 100}%` }}>
                {fa(Math.round(niceMax * f))}
              </span>
            ))}
          </div>
          {hover !== null && hoverDay && (
            <div
              dir="rtl"
              className="pointer-events-none absolute top-2 z-10 grid min-w-32 items-start gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl"
              style={{
                left: `${(x(hover) / W) * 100}%`,
                transform: hover > data.length * 0.75 ? "translateX(-110%)" : "translateX(10%)",
              }}
            >
              <p className="font-medium">{shortDay(hoverDay.day)}</p>
              <div className="grid gap-1.5">
                <div className="flex w-full items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-[2px] bg-primary" />
                  <span className="text-muted-foreground">چیدنی‌ها</span>
                  <span className="ms-auto font-mono font-medium tabular-nums">{fa(hoverDay.items)}</span>
                </div>
                <div className="flex w-full items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-[2px] bg-chart-2" />
                  <span className="text-muted-foreground">سفره‌ها</span>
                  <span className="ms-auto font-mono font-medium tabular-nums">{fa(hoverDay.sofrehs)}</span>
                </div>
              </div>
            </div>
          )}
        </div>
        <div dir="ltr" className="mt-2 flex justify-between px-1 text-xs text-muted-foreground tabular-nums">
          {data.map((d, i) =>
            i % labelEvery === 0 || i === data.length - 1 ? <span key={d.day}>{shortDay(d.day)}</span> : null,
          )}
        </div>
      </CardContent>
    </Card>
  )
}
