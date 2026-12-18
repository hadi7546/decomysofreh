"use client"

import { useRef, useState } from "react"
import { CalendarDays, Clock3, Flame, Gift } from "lucide-react"

import { fa } from "@/lib/format"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { AdminDay, AdminItem, HourlyData, HourlyScope } from "@/lib/types"
import { cn } from "@/lib/utils"
import { ActivityChart, HourlyChart } from "@/components/admin/charts"
import { HOUR_SCOPES, HOUR_SCOPE_NOUN, hourRange } from "@/components/admin/common"
import { EmptyState, ItemFeedRow, SectionCard, StatCard } from "@/components/admin/primitives"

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

  const pending = useRef<AbortController | null>(null)
  const [failed, setFailed] = useState(false)

  function beginRequest() {
    pending.current?.abort()
    const ctl = new AbortController()
    pending.current = ctl
    setFailed(false)
    return ctl.signal
  }

  async function changeHourScope(scope: HourlyScope) {
    if (scope === hourScope && !busyHour) return
    const signal = beginRequest()
    setSelHour(null)
    setBusyHourItems(false)
    setBusyHour(true)
    const res = await fetch(`/api/admin/hourly?scope=${scope}`, { signal }).catch(() => null)
    const data = await res?.json().catch(() => null)
    if (signal.aborted) return
    setBusyHour(false)
    if (!res?.ok || !data) return setFailed(true)
    setHourScope(scope)
    setHourData(data)
  }

  async function selectHour(h: number) {
    if (busyHour) return
    if (h === selHour) {
      pending.current?.abort()
      setBusyHourItems(false)
      setSelHour(null)
      return
    }
    setSelHour(h)
    setHourRows([])
    setHourTotal(0)
    await loadHour(h, 0)
  }

  async function loadHour(hour: number, offset: number) {
    const signal = beginRequest()
    setBusyHourItems(true)
    const res = await fetch(`/api/admin/hour?scope=${hourScope}&hour=${hour}&limit=20&offset=${offset}`, { signal }).catch(() => null)
    const data = await res?.json().catch(() => null)
    if (signal.aborted) return
    setBusyHourItems(false)
    if (!res?.ok || !data) return setFailed(true)
    setHourRows(old => offset ? [...old, ...data.rows] : data.rows)
    setHourTotal(data.total)
  }

  async function loadMoreItems() {
    setFailed(false)
    setBusyMoreItems(true)
    const res = await fetch(`/api/admin/more?kind=items&limit=30&offset=${items.length + moreItems.length}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyMoreItems(false)
    if (!res?.ok || !data) return setFailed(true)
    setMoreItems([...moreItems, ...data.rows])
  }

  const allItems = [...items, ...moreItems]
  const seriesItems = series.reduce((n, d) => n + d.items, 0)
  const seriesSofrehs = series.reduce((n, d) => n + d.sofrehs, 0)
  const peak = hourData.top5[0]

  return (
    <div className="space-y-4 lg:space-y-5">
      {failed && <p role="alert" className="text-sm text-destructive">دریافت فعالیت‌ها انجام نشد. دوباره تلاش کنید.</p>}
      <section className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 lg:gap-4 xl:grid-cols-4" aria-label="شاخص‌های فعالیت">
        <StatCard label={"چیدنی " + HOUR_SCOPE_NOUN[hourScope]} value={fa(hourData.total)} icon={Gift} hint="بر اساس بازه‌ی انتخابی پایین" />
        <StatCard
          label="شلوغ‌ترین ساعت"
          value={peak ? fa(peak.hour) : fa(0)}
          icon={Flame}
          hint={peak ? fa(peak.n) + " چیدنی در ساعت " + hourRange(peak.hour) : "داده‌ای نیست"}
        />
        <StatCard label="چیدنی ۱۴ روز اخیر" value={fa(seriesItems)} icon={CalendarDays} spark={series.map((d) => d.items)} />
        <StatCard label="سفره‌ی ۱۴ روز اخیر" value={fa(seriesSofrehs)} icon={Clock3} spark={series.map((d) => d.sofrehs)} sparkColor="var(--chart-2)" />
      </section>

      <SectionCard
        title="فعالیت ساعتی"
        description="چیدنی‌ها به تفکیک ساعت شبانه‌روز (وقت تهران). روی هر ساعت بزن تا چیدنی‌هاش رو ببینی."
        action={
          <div className="flex flex-wrap items-center gap-1 rounded-lg border bg-muted/40 p-1" role="group" aria-label="بازه‌ی فعالیت ساعتی">
            {HOUR_SCOPES.map((s) => (
              <Button
                key={s.id}
                variant={hourScope === s.id ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={hourScope === s.id}
                onClick={() => changeHourScope(s.id)}
                className={cn(hourScope === s.id && "bg-gold/15 font-bold text-gold hover:bg-gold/20")}
              >
                {s.label}
              </Button>
            ))}
          </div>
        }
      >
        <div className={cn("transition-opacity", busyHour && "pointer-events-none opacity-50")}>
          <HourlyChart data={hourData.hours} selected={selHour} onSelect={selectHour} />
        </div>

        {hourData.top5.length > 0 && (
          <div className="mt-5 border-t pt-4">
            <h3 className="mb-2.5 text-sm font-bold">شلوغ‌ترین ساعت‌ها</h3>
            <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
              {hourData.top5.map((d, i) => (
                <li key={d.hour}>
                  <button
                    type="button"
                    onClick={() => selectHour(d.hour)}
                    aria-pressed={selHour === d.hour}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl border bg-muted/30 p-3 text-start transition-colors hover:bg-muted/60",
                      selHour === d.hour && "border-primary/60 bg-primary/10",
                    )}
                  >
                    <span className="grid size-7 shrink-0 place-items-center rounded-full border bg-card text-[13px] font-extrabold tabular-nums">
                      {fa(i + 1)}
                    </span>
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

        {selHour !== null && (
          <div className="mt-5 border-t pt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-bold">چیدنی‌های ساعت {hourRange(selHour)}</h3>
              <Badge variant="secondary">
                {fa(hourTotal)} مورد {HOUR_SCOPE_NOUN[hourScope]}
              </Badge>
            </div>
            {hourRows.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">{busyHourItems ? "در حال بارگذاری…" : "موردی نیست."}</p>
            ) : (
              <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-x-6 md:grid-cols-2">
                {hourRows.map((it) => (
                  <ItemFeedRow key={it.id} item={it} time="hour" />
                ))}
              </div>
            )}
            {hourRows.length < hourTotal && (
              <Button variant="outline" size="sm" loading={busyHourItems} onClick={() => selHour !== null && loadHour(selHour, hourRows.length)} className="mt-3 w-full">
                نمایش بیشتر
              </Button>
            )}
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="۱۴ روز اخیر"
        description="روند ساخته‌شدن سفره‌ها و گذاشته‌شدن چیدنی‌ها"
        action={
          <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
            {fa(seriesSofrehs)} سفره · {fa(seriesItems)} چیدنی
          </span>
        }
      >
        <ActivityChart series={series} showRange={false} />
      </SectionCard>

      <SectionCard title="آخرین چیدنی‌ها" description="تازه‌ترین هدیه‌ها روی همه‌ی سفره‌ها" action={<Badge variant="secondary">{fa(allItems.length)} مورد</Badge>}>
        {allItems.length === 0 ? (
          <EmptyState title="هنوز چیدنی‌ای گذاشته نشده" />
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-x-6 md:grid-cols-2">
            {allItems.map((it) => (
              <ItemFeedRow key={it.id} item={it} />
            ))}
          </div>
        )}
        {allItems.length < totalItems && (
          <Button variant="outline" size="sm" loading={busyMoreItems} onClick={loadMoreItems} className="mt-3 w-full">
            نمایش بیشتر
          </Button>
        )}
      </SectionCard>
    </div>
  )
}
