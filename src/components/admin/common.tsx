"use client"

import { fa } from "@/components/sofreh"
import type { HourlyScope, SofrehFilter } from "@/lib/db"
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
