"use client"

import { fa } from "@/components/sofreh"
import type { DesignCount, HourlyCount, ItemKindCount } from "@/lib/db"
import { cn } from "@/lib/utils"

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
              {/* one string, not {label}: {n}: React renders a multi-child <title> empty on the server, which breaks hydration */}
              <title>{`${d.label}: ${fa(d.n)}`}</title>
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

export function HourlyChart({ data, caption, selected, onSelect }: { data: HourlyCount[]; caption?: string | null; selected?: number | null; onSelect?: (hour: number) => void }) {
  if (data.length === 0) return <p className="text-sm text-muted-foreground">داده‌ای نیست.</p>
  const max = Math.max(1, ...data.map((d) => d.n))
  const total = data.reduce((s, d) => s + d.n, 0)

  return (
    <div>
      <div dir="ltr" className="flex h-24 items-end gap-px">
        {data.map((d) => (
          <div key={d.hour} className="relative flex flex-1 flex-col justify-end" style={{ height: "100%" }}>
            <button
              type="button"
              title={`ساعت ${fa(d.hour)} · ${fa(d.n)} چیدنی`}
              aria-label={`ساعت ${fa(d.hour)} · ${fa(d.n)} چیدنی`}
              onClick={() => onSelect?.(d.hour)}
              className={cn("w-full rounded-t-[2px] transition-colors", d.n ? (selected === d.hour ? "bg-gold" : "bg-gold/50 hover:bg-gold") : "bg-transparent", onSelect ? "cursor-pointer" : "cursor-default")}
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
      {caption !== null && <p className="mt-1 text-center text-[11px] text-muted-foreground">{caption ?? `مجموع ${fa(total)} چیدنی در شبانه‌روز (به وقت تهران)`}</p>}
    </div>
  )
}