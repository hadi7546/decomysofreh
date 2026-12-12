"use client"

import Link from "next/link"
import { useState } from "react"

import { ItemArt } from "@/components/art/items"
import { fa } from "@/components/sofreh"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ITEMS } from "@/lib/catalog"
import type { AdminDay, AdminItem, HourlyData, HourlyScope } from "@/lib/db"
import { cn } from "@/lib/utils"
import { HourlyChart } from "@/components/admin-charts"
import { ChartAreaInteractive } from "@/components/admin/charts"
import { HOUR_SCOPES, HOUR_SCOPE_NOUN, hourRange, hourTime, when } from "@/components/admin/common"

function ItemRows({ rows, time }: { rows: AdminItem[]; time: (t: number) => string }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="ps-6">مهمون</TableHead>
          <TableHead>هدیه</TableHead>
          <TableHead>سفره</TableHead>
          <TableHead className="pe-6">زمان</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((it) => (
          <TableRow key={it.id}>
            <TableCell className="ps-6 font-medium">{it.guest}</TableCell>
            <TableCell>
              <span className="flex items-center gap-2">
                <ItemArt kind={it.kind} className="w-7 shrink-0" />
                {ITEMS[it.kind]}
              </span>
            </TableCell>
            <TableCell>
              <Link href={"/s/" + it.sofrehId} className="hover:underline">
                سفره‌ی {it.sofreh}
              </Link>
            </TableCell>
            <TableCell className="pe-6 text-muted-foreground">{time(it.created_at)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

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
    <>
      <Card>
        <CardHeader>
          <CardTitle>فعالیت ساعتی</CardTitle>
          <CardDescription>چیدنی‌ها به تفکیک ساعت شبانه‌روز (وقت تهران). روی هر ساعت بزن تا چیدنی‌هاش رو ببینی.</CardDescription>
          <CardAction>
            <div role="group" aria-label="بازه‌ی فعالیت ساعتی" className="inline-flex w-fit items-center justify-center rounded-lg bg-muted p-[3px] text-muted-foreground">
              {HOUR_SCOPES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={hourScope === s.id}
                  onClick={() => changeHourScope(s.id)}
                  className={cn(
                    "inline-flex h-7 cursor-pointer items-center justify-center rounded-md px-2.5 text-sm font-medium whitespace-nowrap transition-[color,box-shadow] hover:text-foreground",
                    hourScope === s.id && "bg-background text-foreground shadow-sm dark:bg-input/30",
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </CardAction>
        </CardHeader>
        <CardContent className="space-y-6">
          <p className="text-sm text-muted-foreground tabular-nums">
            {busyHour ? "…" : fa(hourData.total) + " چیدنی " + HOUR_SCOPE_NOUN[hourScope]}
          </p>
          {hourData.top5.length > 0 && (
            <div>
              <h3 className="mb-3 text-sm font-medium">شلوغ‌ترین ساعت‌ها</h3>
              <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                {hourData.top5.map((d, i) => (
                  <li key={d.hour}>
                    <button
                      type="button"
                      onClick={() => selectHour(d.hour)}
                      aria-pressed={selHour === d.hour}
                      className={cn(
                        "flex w-full cursor-pointer flex-col gap-1 rounded-xl border bg-card p-4 text-start shadow-sm transition-colors hover:bg-muted/50",
                        selHour === d.hour && "border-ring bg-accent",
                      )}
                    >
                      <span className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                        ساعت {hourRange(d.hour)}
                        <Badge variant="outline">{fa(i + 1)}</Badge>
                      </span>
                      <span className="text-2xl font-semibold tabular-nums">{fa(d.n)}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        چیدنی{hourData.total > 0 && " · " + fa(Math.round((d.n / hourData.total) * 100)) + "٪"}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <HourlyChart data={hourData.hours} caption={null} selected={selHour} onSelect={selectHour} />
          {selHour !== null && (
            <div className="space-y-3 border-t pt-6">
              <div>
                <h3 className="text-sm font-medium">چیدنی‌های ساعت {hourRange(selHour)}</h3>
                <p className="text-sm text-muted-foreground tabular-nums">{fa(hourTotal)} مورد {HOUR_SCOPE_NOUN[hourScope]}</p>
              </div>
              {hourRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">{busyHourItems ? "…" : "موردی نیست."}</p>
              ) : (
                <div className="-mx-6 overflow-hidden">
                  <ItemRows rows={hourRows} time={hourTime} />
                </div>
              )}
              {hourRows.length < hourTotal && (
                <Button variant="outline" size="sm" loading={busyHourItems} onClick={loadMoreHourItems} className="w-full">
                  نمایش بیشتر
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <ChartAreaInteractive series={series} title="۱۴ روز اخیر" showRange={false} />

      <Card>
        <CardHeader>
          <CardTitle>آخرین چیدنی‌ها</CardTitle>
          <CardDescription>
            {fa(allItems.length)} مورد از {fa(totalItems)} چیدنی · {fa(seriesSofrehs)} سفره و {fa(seriesItems)} چیدنی در ۱۴ روز اخیر
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          {allItems.length === 0 ? (
            <p className="px-6 text-sm text-muted-foreground">هنوز چیدنی‌ای گذاشته نشده.</p>
          ) : (
            <ItemRows rows={allItems} time={when} />
          )}
          {allItems.length < totalItems && (
            <div className="px-6 pt-4">
              <Button variant="outline" size="sm" loading={busyMoreItems} onClick={loadMoreItems} className="w-full">
                نمایش بیشتر
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  )
}
