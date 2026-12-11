"use client"

import type { ReactNode } from "react"

import { fa } from "@/components/sofreh"
import type { AdminDay, HourlyScope, SofrehFilter } from "@/lib/db"
import type { CarpetKey } from "@/lib/catalog"
import { CARPETS } from "@/lib/catalog"

export const whenFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" })
export const shortDayFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "short", timeZone: "Asia/Tehran" })
export const hourTimeFmt = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" })

export const when = (t: number) => whenFmt.format(t)
export const hourTime = (t: number) => hourTimeFmt.format(t)
export const hourRange = (h: number) => fa(h) + " تا " + fa((h + 1) % 24)

export const HOUR_SCOPES: { id: HourlyScope; label: string }[] = [
  { id: "today", label: "امروز" },
  { id: "yesterday", label: "دیروز" },
  { id: "week", label: "۷ روز اخیر" },
  { id: "all", label: "همه‌وقت" },
]
export const HOUR_SCOPE_NOUN: Record<HourlyScope, string> = { today: "امروز", yesterday: "دیروز", week: "در ۷ روز اخیر", all: "در همه‌وقت" }

export const shortDay = (t: number) => shortDayFmt.format(t)

export const designName = (d: string) => CARPETS[d as CarpetKey] ?? "عکس دلخواه"

export const FILTER_LABELS: Record<SofrehFilter, string> = { all: "همه", empty: "خالی", full: "پُر", multi: "چندصفحه‌ای", files: "فایل‌دار" }

// small "today vs yesterday" hint for the tiles
export const deltaHint = (today: number, yesterday: number) => {
  const d = today - yesterday
  if (d > 0) return "+" + fa(d) + " نسبت به دیروز"
  if (d < 0) return fa(-d) + " کمتر از دیروز"
  return "مثل دیروز"
}

// one heading style for every dashboard group
export function SectionHead({ title, meta }: { title: string; meta?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-lg font-bold">{title}</h2>
      {meta && <span className="text-xs text-muted-foreground">{meta}</span>}
    </div>
  )
}

export function MultiLineChart({ series }: { series: AdminDay[] }) {
  if (series.length === 0) return null
  const maxSofrehs = Math.max(1, ...series.map((d) => d.sofrehs))
  const maxItems = Math.max(1, ...series.map((d) => d.items))
  const yMax = Math.max(maxSofrehs, maxItems)
  // round up to a nice ceiling
  const niceMax = yMax <= 5 ? 5 : yMax <= 10 ? 10 : Math.ceil(yMax / 5) * 5

  const pad = { top: 12, right: 12, bottom: 20, left: 32 }
  const W = 600
  const H = 200
  const plotW = W - pad.left - pad.right
  const plotH = H - pad.top - pad.bottom
  const n = series.length

  const x = (i: number) => pad.left + (i / (n - 1)) * plotW
  const y = (v: number) => pad.top + plotH - (v / niceMax) * plotH

  const sofrehPoints = series.map((d, i) => `${x(i)},${y(d.sofrehs)}`).join(" ")
  const itemPoints = series.map((d, i) => `${x(i)},${y(d.items)}`).join(" ")

  const gridLines = [0, niceMax / 4, niceMax / 2, (niceMax * 3) / 4, niceMax].map((v) => (
    <g key={v}>
      <line x1={pad.left} y1={y(v)} x2={W - pad.right} y2={y(v)} stroke="currentColor" className="text-border/50" strokeWidth={0.5} strokeDasharray="3 3" />
      <text x={pad.left - 5} y={y(v) + 4} textAnchor="end" className="fill-muted-foreground text-[10px]" fontFamily="Vazirmatn, sans-serif">
        {fa(v)}
      </text>
    </g>
  ))

  return (
    <div className="mt-4" dir="ltr">
      {/* legend */}
      <div className="mb-2 flex items-center justify-end gap-5 text-xs" dir="rtl">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-gold" />
          چیدنی‌ها
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-400" />
          سفره‌ها
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible" preserveAspectRatio="xMidYMid meet">
        {gridLines}
        {/* sofrehs line (slate) */}
        <polyline points={sofrehPoints} fill="none" stroke="#94a3b8" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {series.map((d, i) => (
          <circle key={"s" + i} cx={x(i)} cy={y(d.sofrehs)} r={3} fill="#94a3b8" stroke="#fff" strokeWidth={1.5}>
            <title>{shortDay(d.day) + " · " + fa(d.sofrehs) + " سفره"}</title>
          </circle>
        ))}
        {/* items line (gold) */}
        <polyline points={itemPoints} fill="none" stroke="currentColor" className="text-gold" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {series.map((d, i) => (
          <circle key={"i" + i} cx={x(i)} cy={y(d.items)} r={3} fill="currentColor" className="fill-gold" stroke="#fff" strokeWidth={1.5}>
            <title>{shortDay(d.day) + " · " + fa(d.items) + " چیدنی"}</title>
          </circle>
        ))}
      </svg>
      {/* x-axis labels */}
      <div className="mt-1 flex justify-between text-[11px] text-muted-foreground tabular-nums" dir="ltr">
        {series.map((d, i) => (
          <span key={d.day} className={i > 0 && i < series.length - 1 ? "hidden sm:inline" : ""}>
            {shortDay(d.day)}
          </span>
        ))}
      </div>
    </div>
  )
}
