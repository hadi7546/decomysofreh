"use client"

import { useEffect, useState } from "react"

import { Logo } from "@/components/logo"
import { GrowthChart, type Series } from "./growth-chart"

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

type Report = {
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
              <GrowthChart data={report.live.series} unit="سفره" />
            </section>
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
