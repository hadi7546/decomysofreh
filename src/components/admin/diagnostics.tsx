"use client"

import { useEffect, useState } from "react"

import { fa } from "@/lib/format"
import { EmptyState, SectionCard } from "@/components/admin/primitives"

// Reports from the hidden /check diagnostic link: anonymized
// connectivity probes from users who hit "اینترنت قطع شد" while
// creating a sofreh. Ask the user for their report code to find it.

type Probe = { name: string; ok: boolean; ms: number | null; status?: number; error?: string }
type Report = {
  code: string
  country: string
  ua: string
  createdAt: number
  data: {
    webview?: string | null
    tz?: string
    lang?: string
    effectiveType?: string | null
    downlink?: number | null
    medianMs?: number | null
    refHost?: string
    probes?: Probe[]
  } | null
}

export function DiagnosticsPage() {
  const [reports, setReports] = useState<Report[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/admin/diag")
      .then(r => (r.ok ? r.json() : null))
      .then(d => setReports(d?.reports ?? []))
      .catch(() => setReports([]))
  }, [])

  return (
    <SectionCard title="تشخیص اتصال" description="گزارش‌های لینک بررسی اتصال (/check) برای خطای «اینترنت قطع شد» هنگام ساخت سفره">
      {reports === null ? (
        <p className="py-6 text-sm text-muted-foreground">در حال دریافت…</p>
      ) : reports.length === 0 ? (
        <EmptyState title="هنوز گزارشی نیست" hint="لینک /check رو برای کاربری که خطا می‌گیره بفرست؛ گزارشش اینجا میاد." />
      ) : (
        <div className="space-y-2">
          {reports.map(r => {
            const probes = r.data?.probes ?? []
            const failed = probes.filter(p => !p.ok).length
            const when = new Date(r.createdAt).toLocaleString("fa-IR", { timeZone: "Asia/Tehran" })
            return (
              <div key={r.code + r.createdAt} className="rounded-xl border p-3 text-sm">
                <button className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-start" onClick={() => setOpen(open === r.code ? null : r.code)}>
                  <bdi dir="ltr" className="font-extrabold tracking-widest">{r.code}</bdi>
                  <span className="text-muted-foreground">{when}</span>
                  {r.data?.webview && <span className="font-bold text-destructive">وب‌ویو: {r.data.webview}</span>}
                  {r.country && <span>کشور: {r.country}</span>}
                  {r.data?.tz && r.data.tz !== "Asia/Tehran" && <span className="text-destructive">{r.data.tz}</span>}
                  {r.data?.effectiveType && <span>{r.data.effectiveType}</span>}
                  {r.data?.medianMs != null && <span>میانه: {fa(r.data.medianMs)}ms</span>}
                  <span className={failed ? "font-bold text-destructive" : "text-muted-foreground"}>
                    {failed ? `${fa(failed)} تست قطع شد` : "همه تست‌ها سالم"}
                  </span>
                </button>
                {open === r.code && (
                  <div className="mt-3 space-y-1 border-t pt-3">
                    {probes.map((p, i) => (
                      <div key={i} className="flex justify-between gap-3">
                        <span>{p.ok ? "✅" : "❌"} {p.name}</span>
                        <span className="tabular-nums text-muted-foreground">{p.ms != null ? `${fa(p.ms)}ms` : ""}{p.status ? ` · ${fa(p.status)}` : ""}{p.error ? ` · ${p.error}` : ""}</span>
                      </div>
                    ))}
                    <p dir="ltr" className="break-all pt-2 text-xs text-muted-foreground">{r.ua}</p>
                    {r.data?.refHost && <p className="text-xs text-muted-foreground">ارجاع: {r.data.refHost}</p>}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </SectionCard>
  )
}
