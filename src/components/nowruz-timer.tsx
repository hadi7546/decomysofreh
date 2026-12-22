"use client"

import { useEffect, useState } from "react"

import { fa } from "@/components/sofreh"
import { NOWRUZ_ENABLED, NOWRUZ_FROM } from "@/lib/nowruz"

// Prepared at Hadi's order before Yalda; stays hidden until Yalda is over.
// Client-side gate, so the cached static home flips on its own at midnight
// Tehran on 1 Dey (2026-12-22) with no deploy or admin action.
const SHOW_FROM = NOWRUZ_ENABLED ? NOWRUZ_FROM : Number.POSITIVE_INFINITY
const ESFAND_20 = Date.parse("2027-03-11T00:00:00+03:30") // 20 Esfand 1405
const TAHVIL = Date.parse("2027-03-20T23:54:00+03:30") // tahvil-e sal 1406, Tehran

function parts(diff: number): [number, string][] {
  const s = Math.floor(diff / 1000)
  return [
    [Math.floor(s / 86400), "روز"],
    [Math.floor(s / 3600) % 24, "ساعت"],
    [Math.floor(s / 60) % 60, "دقیقه"],
    [s % 60, "ثانیه"],
  ]
}

function Row({ label, at, now }: { label: string; at: number; now: number }) {
  const diff = at - now
  if (diff <= 0) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm">
        {parts(diff).map(([v, unit], i) => (
          <span key={unit}>
            {i > 0 && " و "}
            <span className="inline-block min-w-[2ch] text-center font-bold text-foreground" suppressHydrationWarning>
              {fa(v)}
            </span>{" "}
            {unit}
          </span>
        ))}
      </span>
    </div>
  )
}

export function NowruzTimer() {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  if (now === null || now < SHOW_FROM || now >= TAHVIL) return null
  return (
    <div className="mt-6 space-y-2 rounded-xl border border-gold/40 bg-gold/8 px-4 py-3">
      <Row label="تا ۲۰ اسفند:" at={ESFAND_20} now={now} />
      <Row label="تا نوروز و تحویل سال:" at={TAHVIL} now={now} />
    </div>
  )
}
