"use client"

import { useCallback, useEffect, useRef, useState } from "react"

// Hidden diagnostic page (/check) for "اینترنت قطع شد" reports while
// creating a sofreh. It probes the connection the way creation uses
// it (small GETs, creation-sized POSTs, CDN image), detects in-app
// webviews, and posts an anonymized report the admin can read under
// «تشخیص اتصال». No name, username or password is collected.

type Probe = { name: string; ok: boolean; ms: number | null; status?: number; error?: string }
type Row = { label: string; value: string; bad?: boolean }

const fa = (n: number) => n.toLocaleString("fa-IR")

function webviewOf(ua: string): string | null {
  if (/Instagram/i.test(ua)) return "اینستاگرام"
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return "فیسبوک"
  if (/Telegram/i.test(ua)) return "تلگرام"
  if (/WhatsApp/i.test(ua)) return "واتساپ"
  if (/Line\//i.test(ua)) return "لاین"
  if (/Twitter/i.test(ua)) return "توییتر"
  if (/; wv\)/i.test(ua)) return "وب‌ویوی اندروید"
  if (/GSA\//i.test(ua)) return "اپ گوگل"
  return null
}

async function timed(name: string, run: () => Promise<Response>): Promise<Probe> {
  const t0 = performance.now()
  try {
    const res = await run()
    await res.arrayBuffer().catch(() => null)
    return { name, ok: res.ok, ms: Math.round(performance.now() - t0), status: res.status }
  } catch (e) {
    return { name, ok: false, ms: Math.round(performance.now() - t0), error: e instanceof Error ? e.name : "error" }
  }
}

export function DiagCheck() {
  const [rows, setRows] = useState<Row[]>([])
  const [probes, setProbes] = useState<Probe[]>([])
  const [state, setState] = useState<"running" | "done" | "failed">("running")
  const [code, setCode] = useState<string | null>(null)
  const [verdict, setVerdict] = useState<string[]>([])
  const started = useRef(false)

  const run = useCallback(async () => {
    setState("running"); setRows([]); setProbes([]); setCode(null); setVerdict([])
    const ua = navigator.userAgent
    const webview = webviewOf(ua)
    const conn = (navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean } }).connection
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    const standalone = window.matchMedia("(display-mode: standalone)").matches
    let refHost = ""
    try { refHost = document.referrer ? new URL(document.referrer).hostname : "" } catch { refHost = "" }

    const info: Row[] = [
      { label: "مرورگر", value: webview ? `داخل ${webview} باز شده` : "مرورگر معمولی", bad: !!webview },
      { label: "وضعیت اینترنت گوشی", value: navigator.onLine ? "متصل" : "قطع", bad: !navigator.onLine },
      { label: "نوع اتصال", value: conn?.effectiveType ? `${conn.effectiveType}${conn.downlink ? ` · حدود ${fa(conn.downlink)} مگابیت` : ""}${conn.saveData ? " · ذخیره داده روشن" : ""}` : "نامشخص" },
      { label: "منطقه زمانی گوشی", value: tz, bad: tz !== "Asia/Tehran" },
      { label: "زبان گوشی", value: navigator.language },
      { label: "صفحه", value: `${fa(window.innerWidth)}×${fa(window.innerHeight)}${standalone ? " · حالت اپ" : ""}` },
    ]
    if (refHost) info.push({ label: "از کجا اومدی", value: refHost })
    setRows(info)

    const results: Probe[] = []
    const push = (p: Probe) => { results.push(p); setProbes([...results]) }
    let country = ""
    for (let i = 0; i < 5; i++) {
      push(await timed(`چک سرور ${fa(i + 1)}`, () => fetch(`/api/status?diag=${Date.now()}-${i}`, { cache: "no-store" })))
    }
    for (const kb of [1, 16, 64]) {
      const body = JSON.stringify({ probe: "x".repeat(kb * 1024) })
      push(await timed(`ارسال ${fa(kb)} کیلوبایت`, async () => {
        const res = await fetch("/api/diag/ping", { method: "POST", headers: { "content-type": "application/json" }, body, cache: "no-store" })
        const data = await res.clone().json().catch(() => null)
        if (data?.country) country = data.country
        return res
      }))
    }
    push(await timed("عکس فرش از CDN", () => fetch(`https://cdn.decomysofreh.ir/api/design/toranj?w=240&diag=${Date.now()}`, { cache: "no-store" })))
    push(await timed("چک نام کاربری", () => fetch(`/api/username/check?username=diagprobe${Date.now() % 100000}`, { cache: "no-store" })))

    const failed = results.filter(p => !p.ok)
    const okMs = results.filter(p => p.ok && p.ms != null).map(p => p.ms as number).sort((a, b) => a - b)
    const median = okMs.length ? okMs[Math.floor(okMs.length / 2)] : null
    const notes: string[] = []
    if (webview) notes.push(`این صفحه داخل ${webview} باز شده. ساخت سفره رو مستقیم توی مرورگر گوشی (کروم یا سافاری) انجام بده، نه داخل ${webview}.`)
    if (tz !== "Asia/Tehran") notes.push("منطقه زمانی گوشی تهران نیست؛ اگه VPN روشنه، وسط ساخت سفره روشن‌خاموشش نکن.")
    if (country && country !== "IR") notes.push("اتصالت از خارج از ایران دیده می‌شه (احتمالاً VPN). یا با VPN بساز یا بدونش، ولی وسطش عوضش نکن.")
    if (failed.length) notes.push(`${fa(failed.length)} تا از تست‌ها قطع شد؛ یعنی اتصال وسط راه می‌بره. یه بار با اینترنت دیگه (وای‌فای یا داده) امتحان کن.`)
    if (median != null && median > 2500) notes.push("سرعت رسیدن به سرور کنده؛ چند دقیقه دیگه دوباره امتحان کن.")
    if (!notes.length) notes.push("همه تست‌ها سالم رد شدن. الان دوباره ساخت سفره رو امتحان کن؛ اگه باز خطا داد، کد پایین رو برای پشتیبانی بفرست.")
    setVerdict(notes)

    try {
      const res = await fetch("/api/diag/report", {
        method: "POST", headers: { "content-type": "application/json" }, cache: "no-store",
        body: JSON.stringify({
          v: 1, webview, online: navigator.onLine, tz, lang: navigator.language,
          effectiveType: conn?.effectiveType ?? null, downlink: conn?.downlink ?? null,
          rtt: conn?.rtt ?? null, saveData: conn?.saveData ?? null,
          viewport: [window.innerWidth, window.innerHeight], dpr: window.devicePixelRatio,
          standalone, refHost, country, medianMs: median, probes: results,
        }),
      })
      const data = await res.json().catch(() => null)
      if (data?.code) setCode(data.code)
      setState("done")
    } catch {
      setState("failed")
    }
  }, [])

  useEffect(() => {
    if (started.current) return
    started.current = true
    void run()
  }, [run])

  return (
    <main className="mx-auto w-full max-w-xl px-4 py-10" dir="rtl">
      <h1 className="text-2xl font-extrabold">بررسی اتصال</h1>
      <p className="mt-2 text-sm leading-7 text-muted-foreground">
        این صفحه اتصالت رو مثل وقتی سفره می‌سازی تست می‌کنه تا بفهمیم خطای «اینترنت قطع شد» از کجاست.
        اسم و رمزت اینجا گرفته نمی‌شه.
      </p>

      <section className="mt-6 space-y-2 rounded-2xl border bg-card p-4">
        {rows.map(r => (
          <div key={r.label} className="flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">{r.label}</span>
            <span className={r.bad ? "font-bold text-destructive" : "font-medium"}>{r.value}</span>
          </div>
        ))}
      </section>

      <section className="mt-4 space-y-2 rounded-2xl border bg-card p-4">
        <h2 className="font-bold">تست‌های اتصال</h2>
        {probes.map((p, i) => (
          <div key={i} className="flex items-center justify-between gap-3 text-sm">
            <span>{p.ok ? "✅" : "❌"} {p.name}</span>
            <span className="tabular-nums text-muted-foreground">
              {p.ms != null ? `${fa(p.ms)} میلی‌ثانیه` : ""}{p.status ? ` · ${fa(p.status)}` : ""}{p.error ? ` · ${p.error}` : ""}
            </span>
          </div>
        ))}
        {state === "running" && <p className="text-sm text-muted-foreground">در حال تست…</p>}
      </section>

      {verdict.length > 0 && (
        <section className="mt-4 space-y-2 rounded-2xl border border-gold/40 bg-gold/10 p-4 text-sm leading-7">
          <h2 className="font-bold">نتیجه</h2>
          {verdict.map((v, i) => <p key={i}>{v}</p>)}
        </section>
      )}

      {code && (
        <p className="mt-4 text-center text-sm">
          کد گزارشت: <bdi dir="ltr" className="font-extrabold tracking-widest">{code}</bdi>
          <span className="block text-muted-foreground">اگه باز مشکل داشتی، همین کد رو برای پشتیبانی بفرست.</span>
        </p>
      )}
      {state === "failed" && <p className="mt-4 text-center text-sm text-destructive">گزارش ارسال نشد؛ خود همین قطع‌شدن هم یه نشونه‌ست. دوباره تست کن.</p>}

      <button onClick={() => void run()} disabled={state === "running"}
        className="mt-6 w-full rounded-xl bg-primary py-3 font-bold text-primary-foreground disabled:opacity-50">
        دوباره تست کن
      </button>
      <a href="/" className="mt-3 block text-center text-sm font-bold text-gold">برگرد به صفحه اصلی</a>
    </main>
  )
}
