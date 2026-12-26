"use client"

import { useId, useMemo, useState } from "react"

import { fa } from "@/lib/format"

import styles from "./growth.module.css"

type Hour = [number, number, number | null]
type Metric = "tables" | "views"

type Interval = {
  at: number
  day: string
  tables: number
  views: number | null
  totalTables: number
  totalViews: number | null
  hours: number
  measuredHours: number
}

const tehran = { timeZone: "Asia/Tehran" }
const dayFormat = new Intl.DateTimeFormat("fa-IR", { ...tehran, day: "numeric", month: "long" })
const fullDate = new Intl.DateTimeFormat("fa-IR", { ...tehran, day: "numeric", month: "long", year: "numeric" })
const clock = new Intl.DateTimeFormat("fa-IR", { ...tehran, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })

const metrics = [
  { key: "tables", label: "سفره‌های تازه", peak: "اوج ساخت سفره" },
  { key: "views", label: "بازدید صفحه", peak: "اوج بازدید ثبت‌شده" },
] as const

function collectIntervals(hours: Hour[]) {
  const hourly: Interval[] = []
  const daily: Interval[] = []
  let totalTables = 0
  let totalViews: number | null = null

  for (const [at, tables, views] of [...hours].sort((a, b) => a[0] - b[0])) {
    totalTables += tables
    if (views !== null) totalViews = (totalViews ?? 0) + views

    const day = fullDate.format(at)
    const interval = { at, day, tables, views, totalTables, totalViews, hours: 1, measuredHours: Number(views !== null) }
    hourly.push(interval)

    const currentDay = daily[daily.length - 1]
    if (currentDay?.day !== day) {
      daily.push({ ...interval })
      continue
    }

    currentDay.tables += tables
    if (views !== null) currentDay.views = (currentDay.views ?? 0) + views
    currentDay.totalTables = totalTables
    currentDay.totalViews = totalViews
    currentDay.hours += 1
    currentDay.measuredHours += interval.measuredHours
  }

  return { hourly, daily }
}

function peakOf(intervals: Interval[], metric: Metric) {
  let peak: Interval | undefined
  for (const interval of intervals) {
    const value = interval[metric]
    if (value !== null && (peak === undefined || value > (peak[metric] ?? 0))) {
      peak = interval
    }
  }
  return peak
}

function formatCount(value: number | null) {
  return value === null ? "ثبت نشده" : fa(value)
}

function timeLabel(interval: Interval, hourly: boolean) {
  if (hourly) return `${interval.day}، ساعت ${clock.format(interval.at)}`
  return interval.day
}

function Plot({
  intervals, metric, active, peak, onInspect, onSelect,
}: {
  intervals: Interval[]
  metric: (typeof metrics)[number]
  active: Interval
  peak?: Interval
  onInspect: (at: number | null) => void
  onSelect: (at: number) => void
}) {
  const maximum = Math.max(0, ...intervals.map(interval => interval[metric.key] ?? 0))
  const increment = Math.max(1, Math.ceil(maximum / 4))
  const ticks = [4, 3, 2, 1, 0].map(tick => tick * increment)

  return (
    <div className={styles.plot} data-metric={metric.key}>
      <div className={styles.plotTitle}><span />{metric.label}</div>
      <div className={styles.plotArea} aria-hidden="true">
        <div className={styles.ticks}>
          {ticks.map(tick => <span key={tick}><bdi>{fa(tick)}</bdi></span>)}
        </div>
        <div className={styles.bars} onPointerLeave={() => onInspect(null)}>
          {intervals.map(interval => {
            const value = interval[metric.key]
            const partial = metric.key === "views" && interval.measuredHours > 0 && interval.measuredHours < interval.hours
            return (
              <div
                key={interval.at}
                className={styles.barSlot}
                data-active={interval.at === active.at || undefined}
                onPointerEnter={event => {
                  if (event.pointerType === "mouse") onInspect(interval.at)
                }}
                onClick={() => onSelect(interval.at)}
              >
                <span
                  className={styles.bar}
                  data-missing={value === null || undefined}
                  data-partial={partial || undefined}
                  data-peak={interval.at === peak?.at || undefined}
                  style={value === null ? undefined : { height: `${100 * value / (increment * 4)}%` }}
                />
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export function GrowthChart({ hours }: { hours: Hour[] }) {
  const id = useId()
  const [mode, setMode] = useState<"daily" | "hourly">("daily")
  const [day, setDay] = useState<string>()
  const [selectedAt, setSelectedAt] = useState<number>()
  const [inspectedAt, setInspectedAt] = useState<number | null>(null)

  const { hourly, daily } = useMemo(() => collectIntervals(hours), [hours])
  const tablesPeak = peakOf(hourly, "tables")
  const viewsPeak = peakOf(hourly, "views")
  const selectedDay = daily.find(interval => interval.day === day) ?? peakOf(daily, "tables")
  if (!selectedDay) return <div className={styles.chart}>داده‌ای برای نمایش نیست.</div>

  const isHourly = mode === "hourly"
  const intervals = isHourly ? hourly.filter(interval => interval.day === selectedDay.day) : daily
  const selected = intervals.find(interval => interval.at === selectedAt) ?? (isHourly ? intervals[0] : selectedDay)
  const active = intervals.find(interval => interval.at === inspectedAt) ?? selected

  function selectInterval(at: number) {
    const interval = intervals.find(item => item.at === at)
    if (!interval) return
    setDay(interval.day)
    setSelectedAt(at)
    setInspectedAt(null)
  }

  function goToPeak(peak: Interval) {
    setMode("hourly")
    setDay(peak.day)
    setSelectedAt(peak.at)
    setInspectedAt(null)
  }

  return (
    <div className={styles.chart} dir="rtl">
      <div className={styles.peaks}>
        {metrics.map((metric, index) => {
          const peak = index === 0 ? tablesPeak : viewsPeak
          return (
            <div className={styles.peak} data-metric={metric.key} key={metric.key}>
              <span>{metric.peak}</span>
              <strong>{formatCount(peak?.[metric.key] ?? null)}</strong>
              {peak && (
                <button type="button" onClick={() => goToPeak(peak)}>
                  {dayFormat.format(peak.at)}، ساعت <bdi>{clock.format(peak.at)}</bdi>
                  <span aria-hidden="true"> ↙</span>
                </button>
              )}
            </div>
          )
        })}
      </div>

      <div className={styles.controls}>
        <div className={styles.switch} role="group" aria-label="بازهٔ نمودار">
          <button type="button" aria-pressed={!isHourly} onClick={() => { setMode("daily"); setInspectedAt(null) }}>روزانه</button>
          <button type="button" aria-pressed={isHourly} onClick={() => { setMode("hourly"); setInspectedAt(null) }}>ساعتی</button>
        </div>
        {isHourly && (
          <label>
            روز
            <select value={selectedDay.day} onChange={event => {
              setDay(event.target.value)
              setSelectedAt(undefined)
              setInspectedAt(null)
            }}>
              {daily.map(interval => <option value={interval.day} key={interval.at}>{interval.day}</option>)}
            </select>
          </label>
        )}
        <span className={styles.zone}>به وقت تهران</span>
      </div>

      {metrics.map(metric => (
        <Plot
          key={metric.key}
          intervals={intervals}
          metric={metric}
          active={active}
          peak={isHourly ? (metric.key === "tables" ? tablesPeak : viewsPeak) : undefined}
          onSelect={selectInterval}
          onInspect={setInspectedAt}
        />
      ))}
      <div className={styles.dates} aria-hidden="true">
        {[...new Set([0, Math.floor((intervals.length - 1) / 2), intervals.length - 1])].map(index => (
          <bdi key={index}>{isHourly ? clock.format(intervals[index].at) : dayFormat.format(intervals[index].at)}</bdi>
        ))}
      </div>

      <div className={styles.detail}>
        <label htmlFor={id} className={styles.intervalControl}>
          {isHourly ? "انتخاب ساعت شروع" : "انتخاب روز"}
          <select id={id} value={selected.at} onChange={event => selectInterval(Number(event.target.value))}>
            {intervals.map(interval => (
              <option value={interval.at} key={interval.at}>
                {isHourly ? clock.format(interval.at) : dayFormat.format(interval.at)}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.readout} aria-live={inspectedAt === null ? "polite" : "off"} aria-atomic="true">
          <time dateTime={new Date(active.at).toISOString()}>{timeLabel(active, isHourly)}</time>
          <dl>
            <div data-metric="tables">
              <dt>سفره‌های تازه</dt>
              <dd>{fa(active.tables)}</dd>
              <dt>کل سفره‌ها تا پایان بازه</dt>
              <dd>{fa(active.totalTables)}</dd>
            </div>
            <div data-metric="views">
              <dt>بازدید صفحه</dt>
              <dd>{formatCount(active.views)}</dd>
              <dt>بازدید ثبت‌شده تا پایان بازه</dt>
              <dd>{formatCount(active.totalViews)}</dd>
            </div>
          </dl>
          {active.measuredHours > 0 && active.measuredHours < active.hours && (
            <small>بازدیدها در {fa(active.measuredHours)} ساعت از {fa(active.hours)} ساعت این روز ثبت شده‌اند.</small>
          )}
        </div>
      </div>
    </div>
  )
}
