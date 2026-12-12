"use client"

import { useState } from "react"

import { fa } from "@/components/sofreh"
import type { AdminDay, DesignCount, HourlyCount, ItemKindCount } from "@/lib/db"
import { cn } from "@/lib/utils"
import { shortDay } from "@/components/admin/common"

// Hand-rolled SVG charts: dependency-light, RTL labels, Persian digits.
// Time always flows left (oldest) to right (newest) inside the plot, like
// every analytics tool; surrounding labels stay Persian RTL.

const GOLD = "#e7b45a"
const RED = "#e05a63"
const SLATE = "#9db4c8"
const PALETTE = [GOLD, RED, "#45b8a6", "#7aa2d6", "#a58ad6", "#8fbf6f", "#e08a4c", "#d67ab1", "#5fc4d6", "#c9b458", "#94a3b8", "#b08968"]

function niceCeil(v: number) {
  if (v <= 5) return 5
  if (v <= 10) return 10
  const step = v <= 100 ? 10 : v <= 1000 ? 100 : 500
  return Math.ceil(v / step) * step
}

// ── Sparkline (stat cards) ──────────────────────────────────

export function Sparkline({ values, color = GOLD, className }: { values: number[]; color?: string; className?: string }) {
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
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r={2.6} fill={color} stroke="#17110e" strokeWidth={1.2} />
    </svg>
  )
}

// ── 14-day activity: items area + sofrehs line, hover tooltip ──

export function ActivityChart({ series, height = 264 }: { series: AdminDay[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null)
  if (series.length === 0) return <p className="text-sm text-muted-foreground">داده‌ای نیست.</p>

  const W = 720
  const H = 264
  const pad = { top: 14, right: 14, bottom: 26, left: 40 }
  const plotW = W - pad.left - pad.right
  const plotH = H - pad.top - pad.bottom
  const n = series.length
  const niceMax = niceCeil(Math.max(1, ...series.map((d) => Math.max(d.items, d.sofrehs))))
  const x = (i: number) => pad.left + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW)
  const y = (v: number) => pad.top + plotH - (v / niceMax) * plotH
  const itemLine = series.map((d, i) => `${x(i)},${y(d.items)}`).join(" ")
  const sofrehLine = series.map((d, i) => `${x(i)},${y(d.sofrehs)}`).join(" ")
  const itemArea = `${x(0)},${y(0)} ${itemLine} ${x(n - 1)},${y(0)}`
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(niceMax * f))
  const totalItems = series.reduce((s, d) => s + d.items, 0)
  const totalSofrehs = series.reduce((s, d) => s + d.sofrehs, 0)
  const hovered = hover !== null ? series[hover] : null

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: GOLD }} />
          چیدنی‌ها
          <span className="font-bold tabular-nums">{fa(totalItems)}</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: SLATE }} />
          سفره‌ها
          <span className="font-bold tabular-nums">{fa(totalSofrehs)}</span>
        </span>
        {hovered && (
          <span className="ms-auto rounded-md border bg-popover px-2 py-1 text-[11px] tabular-nums">
            {shortDay(hovered.day)} · {fa(hovered.items)} چیدنی · {fa(hovered.sofrehs)} سفره
          </span>
        )}
      </div>
      <div className="relative" dir="ltr" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height }} preserveAspectRatio="none" role="img" aria-label="نمودار فعالیت ۱۴ روز اخیر">
          <defs>
            <linearGradient id="admin-items-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={GOLD} stopOpacity={0.32} />
              <stop offset="100%" stopColor={GOLD} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={pad.left} y1={y(v)} x2={W - pad.right} y2={y(v)} stroke="currentColor" className="text-border/60" strokeWidth={0.7} strokeDasharray="3 4" />
              <text x={pad.left - 7} y={y(v) + 3.5} textAnchor="end" className="fill-muted-foreground text-[10px] tabular-nums">
                {fa(v)}
              </text>
            </g>
          ))}
          <polygon points={itemArea} fill="url(#admin-items-fill)" />
          <polyline points={sofrehLine} fill="none" stroke={SLATE} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <polyline points={itemLine} fill="none" stroke={GOLD} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />
          {hover !== null && (
            <g>
              <line x1={x(hover)} y1={pad.top} x2={x(hover)} y2={y(0)} stroke="currentColor" className="text-muted-foreground/50" strokeWidth={1} strokeDasharray="3 3" />
              <circle cx={x(hover)} cy={y(series[hover].items)} r={4.5} fill={GOLD} stroke="#17110e" strokeWidth={1.6} />
              <circle cx={x(hover)} cy={y(series[hover].sofrehs)} r={4} fill={SLATE} stroke="#17110e" strokeWidth={1.6} />
            </g>
          )}
          {series.map((d, i) => (
            <rect
              key={d.day}
              x={x(i) - plotW / n / 2}
              y={pad.top}
              width={plotW / n}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
            >
              <title>{`${shortDay(d.day)} · ${fa(d.items)} چیدنی · ${fa(d.sofrehs)} سفره`}</title>
            </rect>
          ))}
          {series.map((d, i) =>
            i % 2 === 0 || i === n - 1 ? (
              <text key={"x" + d.day} x={x(i)} y={H - 6} textAnchor="middle" className="fill-muted-foreground text-[10px]">
                {shortDay(d.day)}
              </text>
            ) : null,
          )}
        </svg>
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
    <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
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
      <ul className="min-w-44 flex-1 space-y-1">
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
            <span className="w-9 text-end text-muted-foreground/70 tabular-nums">{fa(Math.round((d.n / total) * 100))}٪</span>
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
