"use client"

import Link from "next/link"
import { useState } from "react"

import { ItemArt } from "@/components/art/items"
import { fa } from "@/components/sofreh"
import { Button } from "@/components/ui/button"
import { ITEMS } from "@/lib/catalog"
import type { AdminDay, AdminItem, HourlyData, HourlyScope } from "@/lib/db"
import { cn } from "@/lib/utils"
import { HourlyChart } from "@/components/admin-charts"
import { HOUR_SCOPES, HOUR_SCOPE_NOUN, MultiLineChart, SectionHead, hourRange, hourTime, when } from "@/components/admin/common"

export function ActivityPage({ hourly, series, items, totalItems }: { hourly: HourlyData; series: AdminDay[]; items: AdminItem[]; totalItems: number }) {
  const [hourScope, setHourScope] = useState<HourlyScope>("today")
  const [hourData, setHourData] = useState(hourly)
  const [busyHour, setBusyHour] = useState(false)
  const [selHour, setSelHour] = useState<number | null>(null)
  const [hourRows, setHourRows] = useState<AdminItem[]>([])
  const [hourTotal, setHourTotal] = useState(0)
  const [busyHourItems, setBusyHourItems] = useState(false)
  const [moreItems, setMoreItems] = useState<AdminItem[]>([])
  const [busyMoreItems, setBusyMoreItems] = useState(false)

  async function changeHourScope(scope: HourlyScope) {
    if (scope === hourScope) return
    setHourScope(scope)
    setSelHour(null)
    setHourRows([])
    setHourTotal(0)
    setBusyHour(true)
    const res = await fetch(`/api/admin/hourly?scope=${scope}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyHour(false)
    if (!res?.ok || !data) return
    setHourData(data)
  }

  async function selectHour(h: number) {
    if (h === selHour) {
      setSelHour(null)
      setHourRows([])
      setHourTotal(0)
      return
    }
    setSelHour(h)
    setHourRows([])
    setHourTotal(0)
    setBusyHourItems(true)
    const res = await fetch(`/api/admin/hour?scope=${hourScope}&hour=${h}&limit=20&offset=0`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyHourItems(false)
    if (!res?.ok || !data) return
    setHourRows(data.rows)
    setHourTotal(data.total)
  }

  async function loadMoreHourItems() {
    if (selHour === null) return
    setBusyHourItems(true)
    const res = await fetch(`/api/admin/hour?scope=${hourScope}&hour=${selHour}&limit=20&offset=${hourRows.length}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyHourItems(false)
    if (!res?.ok || !data) return
    setHourRows([...hourRows, ...data.rows])
    setHourTotal(data.total)
  }

  async function loadMoreItems() {
    setBusyMoreItems(true)
    const res = await fetch(`/api/admin/more?kind=items&limit=30&offset=${items.length + moreItems.length}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyMoreItems(false)
    if (!res?.ok || !data) return
    setMoreItems([...moreItems, ...data.rows])
  }

  const allItems = [...items, ...moreItems]
  const seriesItems = series.reduce((n, d) => n + d.items, 0)
  const seriesSofrehs = series.reduce((n, d) => n + d.sofrehs, 0)

  return (
    <div>
      <h1 className="mb-4 text-xl font-bold">فعالیت</h1>

      <div className="rounded-2xl border bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-bold">فعالیت ساعتی</h2>
          <span className="text-xs text-muted-foreground">{busyHour ? "…" : fa(hourData.total) + " چیدنی " + HOUR_SCOPE_NOUN[hourScope]}</span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">چیدنی‌ها به تفکیک ساعت شبانه‌روز (وقت تهران). روی هر ساعت بزن تا چیدنی‌هاش رو ببینی.</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {HOUR_SCOPES.map((s) => (
            <Button key={s.id} variant={hourScope === s.id ? "secondary" : "ghost"} size="sm" onClick={() => changeHourScope(s.id)}>
              {s.label}
            </Button>
          ))}
        </div>
        {hourData.top5.length > 0 && (
          <div className="mt-4">
            <h3 className="text-sm font-bold">شلوغ‌ترین ساعت‌ها</h3>
            <ol className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              {hourData.top5.map((d, i) => (
                <li key={d.hour}>
                  <button
                    type="button"
                    onClick={() => selectHour(d.hour)}
                    className={cn("flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-start transition hover:bg-muted/60", selHour === d.hour && "border-gold bg-gold/10")}
                  >
                    <span className="min-w-[1.5rem] font-extrabold text-xl tabular-nums text-gold/60">{fa(i + 1)}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">ساعت {hourRange(d.hour)}</span>
                      <span className="block text-xs text-muted-foreground tabular-nums">
                        {fa(d.n)} چیدنی{hourData.total > 0 && " · " + fa(Math.round((d.n / hourData.total) * 100)) + "٪"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}
        <div className="mt-4">
          <HourlyChart data={hourData.hours} caption={null} selected={selHour} onSelect={selectHour} />
        </div>
        {selHour !== null && (
          <div className="mt-4 border-t pt-4">
            <h3 className="text-sm font-bold">چیدنی‌های ساعت {hourRange(selHour)}</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">{fa(hourTotal)} مورد {HOUR_SCOPE_NOUN[hourScope]}</p>
            {hourRows.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">{busyHourItems ? "…" : "موردی نیست."}</p>
            ) : (
              <ul className="mt-3 divide-y">
                {hourRows.map((it) => (
                  <li key={it.id}>
                    <Link href={"/s/" + it.sofrehId} className="flex items-center gap-3 px-1 py-2.5 transition hover:bg-muted/60">
                      <ItemArt kind={it.kind} className="w-8 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px]">
                          <span className="font-medium">{it.guest}</span>
                          <span className="text-muted-foreground"> · {ITEMS[it.kind]}</span>
                        </p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          سفره‌ی {it.sofreh} · {hourTime(it.created_at)}
                        </p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {hourRows.length < hourTotal && (
              <Button variant="outline" size="sm" loading={busyHourItems} onClick={loadMoreHourItems} className="mt-3 w-full">
                نمایش بیشتر
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="mt-6 rounded-2xl border bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-bold">۱۴ روز اخیر</h2>
          <p className="text-sm text-muted-foreground">
            {fa(seriesSofrehs)} سفره · {fa(seriesItems)} چیدنی
          </p>
        </div>
        <MultiLineChart series={series} />
      </div>

      <div className="mt-10">
        <SectionHead title="آخرین چیدنی‌ها" meta={fa(allItems.length) + " مورد"} />
        {allItems.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">هنوز چیدنی‌ای گذاشته نشده.</p>
        ) : (
          <ul className="mt-3 divide-y rounded-2xl border bg-card">
            {allItems.map((it) => (
              <li key={it.id}>
                <Link href={"/s/" + it.sofrehId} className="flex items-center gap-3 px-3 py-2.5 transition hover:bg-muted/60">
                  <ItemArt kind={it.kind} className="w-8 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px]">
                      <span className="font-medium">{it.guest}</span>
                      <span className="text-muted-foreground"> · {ITEMS[it.kind]}</span>
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      سفره‌ی {it.sofreh} · {when(it.created_at)}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {allItems.length < totalItems && (
          <Button variant="outline" size="sm" loading={busyMoreItems} onClick={loadMoreItems} className="mt-3 w-full">
            نمایش بیشتر
          </Button>
        )}
      </div>
    </div>
  )
}
