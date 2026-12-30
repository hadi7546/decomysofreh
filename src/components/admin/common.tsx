"use client"

import { useSyncExternalStore } from "react"

import { fa } from "@/lib/format"
import type { HourlyScope, SofrehFilter } from "@/lib/types"
import type { CarpetKey } from "@/lib/catalog"
import { CARPETS } from "@/lib/catalog"

export const whenFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" })
export const shortDayFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "short", timeZone: "Asia/Tehran" })
export const hourTimeFmt = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" })

export const when = (t: number) => whenFmt.format(t)
export const hourTime = (t: number) => hourTimeFmt.format(t)
export const hourRange = (h: number) => fa(h) + " تا " + fa((h + 1) % 24)
export const shortDay = (t: number) => shortDayFmt.format(t)

// Compact relative time for table/feed rows; exact time stays in title attrs.
export function relativeTime(t: number, now = Date.now()) {
  const diff = Math.max(0, now - t)
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return "همین حالا"
  if (minutes < 60) return fa(minutes) + " دقیقه پیش"
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return fa(hours) + " ساعت پیش"
  const days = Math.floor(hours / 24)
  if (days < 30) return fa(days) + " روز پیش"
  return shortDay(t)
}

export const HOUR_SCOPES: { id: HourlyScope; label: string }[] = [
  { id: "today", label: "امروز" },
  { id: "yesterday", label: "دیروز" },
  { id: "week", label: "۷ روز اخیر" },
  { id: "all", label: "همه‌وقت" },
]
export const HOUR_SCOPE_NOUN: Record<HourlyScope, string> = { today: "امروز", yesterday: "دیروز", week: "در ۷ روز اخیر", all: "در همه‌وقت" }

export const designName = (d: string) => CARPETS[d as CarpetKey] ?? "عکس دلخواه"

// Design badge tint, neutral like the rest of the panel.
export const DESIGN_TINT: Record<string, string> = {
  toranj: "border-border bg-muted text-muted-foreground",
  kashan: "border-border bg-muted text-muted-foreground",
  qashqai: "border-border bg-muted text-muted-foreground",
  termeh: "border-border bg-muted text-muted-foreground",
  gelim: "border-border bg-muted text-muted-foreground",
  upload: "border-border bg-muted text-muted-foreground",
}

export const FILTER_LABELS: Record<SofrehFilter, string> = { all: "همه", empty: "خالی", full: "پُر", multi: "چندصفحه‌ای", files: "فایل‌دار", voice: "ویس‌دار", upload: "عکس دلخواه", reported: "گزارش‌شده" }

// Signed today-vs-yesterday delta, for stat-card chips.
export function deltaOf(today: number, yesterday: number) {
  const d = today - yesterday
  if (d > 0) return { dir: "up" as const, text: fa(d) + " بیشتر از دیروز" }
  if (d < 0) return { dir: "down" as const, text: fa(-d) + " کمتر از دیروز" }
  return { dir: "flat" as const, text: "مثل دیروز" }
}

// Render only the layout the viewport actually shows. The admin lists used
// to render desktop table AND mobile cards and hide one with CSS, doubling
// DOM + hydration cost on every page. Server snapshot = desktop (matches
// first paint on wide screens; phones swap right after hydration).
export function useIsDesktop() {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia("(min-width: 768px)")
      mq.addEventListener("change", onChange)
      return () => mq.removeEventListener("change", onChange)
    },
    () => window.matchMedia("(min-width: 768px)").matches,
    () => true,
  )
}
