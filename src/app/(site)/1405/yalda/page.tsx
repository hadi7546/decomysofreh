"use client"

import { useEffect, useState } from "react"

import { Logo } from "@/components/logo"
import { GrowthChart, tehranDate, type Series } from "./growth-chart"

const metrics = {
  totalSofrehs: "کل سفره‌ها",
  totalItems: "کل چیدنی‌ها",
  sofrehsToday: "سفره‌های جدید امروز",
  itemsToday: "چیدنی‌های امروز",
  sofrehsLastHour: "سفره‌های یک ساعت اخیر",
  itemsLastHour: "چیدنی‌های یک ساعت اخیر",
  sofrehsYesterday: "سفره‌های جدید دیروز",
  yesterdayWithItemsToday: "سفره‌های دیروز که امروز چیدنی گرفتند",
}

type TimelineEvent = { date: string; title: string; body: string; tag?: string }

type Report = {
  timeline: TimelineEvent[]
  live: Record<keyof typeof metrics, number> & { series: Series }
  sections: { title: string; body: string[]; chart?: Series }[]
}

export default function YaldaPage() {
  const [report, setReport] = useState<Report | null>(null)
  const [message, setMessage] = useState("در حال دریافت گزارش…")

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch("/api/report-1405", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        })
        if (response.status === 403) {
          setMessage("این گزارش خصوصیه.")
          return
        }
        if (!response.ok) throw new Error()
        setReport(await response.json())
      } catch {
        if (!controller.signal.aborted) setMessage("دریافت گزارش ممکن نشد.")
      }
    }
    void load()
    return () => controller.abort()
  }, [])

  return (
    <div className="bg-background text-foreground">
      <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-5 pt-5 pb-14">
        <header className="flex h-10 items-center">
          <a href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
            <Logo className="size-6" />
            سفره‌مو بچین
          </a>
        </header>

        {report ? (
          <article className="mt-10 space-y-9 text-base leading-8 text-foreground/90 sm:text-[17px] sm:leading-9">
            <section className="space-y-4">
              <h1 className="text-3xl font-extrabold leading-snug text-foreground">گزارش لحظه‌ای</h1>
              <dl className="grid grid-cols-2 gap-3">
                {(Object.keys(metrics) as (keyof typeof metrics)[]).map((key) => (
                  <div key={key} className="flex flex-col justify-between rounded-2xl border border-border bg-card p-4">
                    <dt className="text-sm leading-6 text-muted-foreground">{metrics[key]}</dt>
                    <dd className="text-xl font-bold text-gold">{report.live[key].toLocaleString("fa-IR")}</dd>
                  </div>
                ))}
              </dl>
              <GrowthChart data={report.live.series} hourly />
            </section>
            {report.timeline?.length > 0 && <Timeline events={report.timeline} />}
            {report.sections.map(({ title, body, chart }, index) => (
              <section key={index} className="space-y-3">
                <h2 className="text-xl font-bold text-foreground">{title}</h2>
                {body.map((paragraph, i) => <p key={i}>{paragraph}</p>)}
                {chart && <GrowthChart data={chart} />}
              </section>
            ))}
          </article>
        ) : (
          <p role="status" className="mt-10">{message}</p>
        )}
      </main>
    </div>
  )
}

function Timeline({ events }: { events: TimelineEvent[] }) {
  const [filter, setFilter] = useState("")
  const [opened, setOpened] = useState(new Set<number>())
  const tags = new Set<string>()
  const days = new Map<string, number[]>()
  events.forEach(({ date, tag }, i) => {
    if (tag) tags.add(tag)
    if (filter && filter !== tag) return
    if (!days.has(date)) days.set(date, [])
    days.get(date)!.push(i)
  })
  const visible = Array.from(days.values()).flat()
  const allOpen = visible.every((i) => opened.has(i))

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold text-foreground">روزبه‌روز</h2>
        <span className="text-sm text-muted-foreground">{visible.length.toLocaleString("fa-IR")} رویداد</span>
        <button type="button" className="ms-auto text-sm text-gold"
          onClick={() => setOpened(new Set(allOpen ? [] : visible))}>
          {allOpen ? "بستن همه" : "باز کردن همه"}
        </button>
      </div>
      {tags.size > 0 && (
        <div className="flex flex-wrap gap-2">
          {["", ...tags].map((tag) => (
            <button key={tag} type="button" aria-pressed={filter === tag} onClick={() => setFilter(tag)}
              className="rounded-full border border-border px-3 py-1 text-sm aria-pressed:border-gold aria-pressed:bg-gold/10 aria-pressed:text-gold">
              {tag || "همه"}
            </button>
          ))}
        </div>
      )}
      <div>
        {Array.from(days.keys()).sort().map((date) => (
          <div key={date} className="sm:grid sm:grid-cols-[7rem_1fr]">
            <time dateTime={date} className="block border-r border-gold/50 pr-4 font-bold text-gold sm:border-0 sm:pt-2 sm:pr-0">
              {tehranDate.format(Date.parse(date))}
            </time>
            <div className="min-w-0 border-r border-gold/50 pr-4 sm:pr-6">
              {days.get(date)!.map((i) => {
                const { title, body, tag } = events[i]
                const open = opened.has(i)
                return (
                  <div key={i} className="relative pb-4">
                    <span className="absolute top-6 -right-4 size-2.5 translate-x-1/2 rotate-45 bg-gold sm:-right-6" />
                    <div className="rounded-2xl border border-border bg-card">
                      <h3>
                        <button type="button" aria-expanded={open}
                          className="flex w-full items-center gap-2 px-4 py-2 text-right font-bold"
                          onClick={() => {
                            const next = new Set(opened)
                            if (open) next.delete(i)
                            else next.add(i)
                            setOpened(next)
                          }}>
                          <span className="me-auto">{title}</span>
                          {tag && <small className="rounded-full bg-gold/10 px-2 text-xs leading-6 text-gold">{tag}</small>}
                          <span aria-hidden="true" className="text-xl text-gold">{open ? "−" : "+"}</span>
                        </button>
                      </h3>
                      {open && <p className="px-4 pb-4 text-base leading-8">{body}</p>}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
