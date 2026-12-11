"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"

import { ItemArt } from "@/components/art/items"
import { fa } from "@/components/sofreh"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { CARPETS, ITEMS, humanSize, type CarpetKey } from "@/lib/catalog"
import type { AdminDay, AdminExtraStats, AdminItem, AdminSofreh, AdminStats, AdminTopSofreh, ContactMessage, DesignCount, HourlyData, HourlyScope, ItemKindCount, SofrehFilter, TopGuest } from "@/lib/db"
import { cn } from "@/lib/utils"
import { DesignBars, DonutChart, HourlyChart } from "@/components/admin-charts"

export function AdminLogin({ slug }: { slug: string }) {
  const router = useRouter()
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError("")
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, password }),
    }).catch(() => null)
    setBusy(false)
    if (!res?.ok) {
      const data = await res?.json().catch(() => null)
      return setError(data?.error ?? "اینترنت قطع شد، دوباره امتحان کن.")
    }
    router.refresh()
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5">
      <form onSubmit={submit} className="space-y-4 rounded-2xl border bg-card p-5">
        <h1 className="text-xl font-bold">ورود مدیر</h1>
        <div className="space-y-2">
          <Label htmlFor="admin-password">رمز</Label>
          <Input id="admin-password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 text-base" />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" size="xl" className="w-full" loading={busy}>
          ورود
        </Button>
      </form>
    </main>
  )
}

const whenFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" })
const shortDayFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "short", timeZone: "Asia/Tehran" })
const hourTimeFmt = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" })

const when = (t: number) => whenFmt.format(t)
const hourTime = (t: number) => hourTimeFmt.format(t)
const hourRange = (h: number) => fa(h) + " تا " + fa((h + 1) % 24)

const HOUR_SCOPES: { id: HourlyScope; label: string }[] = [
  { id: "today", label: "امروز" },
  { id: "yesterday", label: "دیروز" },
  { id: "week", label: "۷ روز اخیر" },
  { id: "all", label: "همه‌وقت" },
]
const HOUR_SCOPE_NOUN: Record<HourlyScope, string> = { today: "امروز", yesterday: "دیروز", week: "در ۷ روز اخیر", all: "در همه‌وقت" }

const shortDay = (t: number) => shortDayFmt.format(t)

const designName = (d: string) => CARPETS[d as CarpetKey] ?? "عکس دلخواه"

const FILTER_LABELS: Record<SofrehFilter, string> = { all: "همه", empty: "خالی", full: "پُر", multi: "چندصفحه‌ای", files: "فایل‌دار" }

// small "today vs yesterday" hint for the tiles
const deltaHint = (today: number, yesterday: number) => {
  const d = today - yesterday
  if (d > 0) return "+" + fa(d) + " نسبت به دیروز"
  if (d < 0) return fa(-d) + " کمتر از دیروز"
  return "مثل دیروز"
}

function MultiLineChart({ series }: { series: AdminDay[] }) {
  if (series.length === 0) return null
  const maxSofrehs = Math.max(1, ...series.map((d) => d.sofrehs))
  const maxItems = Math.max(1, ...series.map((d) => d.items))
  const yMax = Math.max(maxSofrehs, maxItems)
  // round up to a nice ceiling
  const niceMax = yMax <= 5 ? 5 : yMax <= 10 ? 10 : Math.ceil(yMax / 5) * 5

  const pad = { top: 12, right: 12, bottom: 20, left: 32 }
  const W = 600
  const H = 200
  const plotW = W - pad.left - pad.right
  const plotH = H - pad.top - pad.bottom
  const n = series.length

  const x = (i: number) => pad.left + (i / (n - 1)) * plotW
  const y = (v: number) => pad.top + plotH - (v / niceMax) * plotH

  const sofrehPoints = series.map((d, i) => `${x(i)},${y(d.sofrehs)}`).join(" ")
  const itemPoints = series.map((d, i) => `${x(i)},${y(d.items)}`).join(" ")

  const gridLines = [0, niceMax / 4, niceMax / 2, (niceMax * 3) / 4, niceMax].map((v) => (
    <g key={v}>
      <line x1={pad.left} y1={y(v)} x2={W - pad.right} y2={y(v)} stroke="currentColor" className="text-border/50" strokeWidth={0.5} strokeDasharray="3 3" />
      <text x={pad.left - 5} y={y(v) + 4} textAnchor="end" className="fill-muted-foreground text-[10px]" fontFamily="Vazirmatn, sans-serif">
        {fa(v)}
      </text>
    </g>
  ))

  return (
    <div className="mt-4" dir="ltr">
      {/* legend */}
      <div className="mb-2 flex items-center justify-end gap-5 text-xs" dir="rtl">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-gold" />
          چیدنی‌ها
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-400" />
          سفره‌ها
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible" preserveAspectRatio="xMidYMid meet">
        {gridLines}
        {/* sofrehs line (slate) */}
        <polyline points={sofrehPoints} fill="none" stroke="#94a3b8" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {series.map((d, i) => (
          <circle key={"s" + i} cx={x(i)} cy={y(d.sofrehs)} r={3} fill="#94a3b8" stroke="#fff" strokeWidth={1.5}>
            <title>{shortDay(d.day) + " · " + fa(d.sofrehs) + " سفره"}</title>
          </circle>
        ))}
        {/* items line (gold) */}
        <polyline points={itemPoints} fill="none" stroke="currentColor" className="text-gold" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {series.map((d, i) => (
          <circle key={"i" + i} cx={x(i)} cy={y(d.items)} r={3} fill="currentColor" className="fill-gold" stroke="#fff" strokeWidth={1.5}>
            <title>{shortDay(d.day) + " · " + fa(d.items) + " چیدنی"}</title>
          </circle>
        ))}
      </svg>
      {/* x-axis labels */}
      <div className="mt-1 flex justify-between text-[11px] text-muted-foreground tabular-nums" dir="ltr">
        {series.map((d, i) => (
          <span key={d.day} className={i > 0 && i < series.length - 1 ? "hidden sm:inline" : ""}>
            {shortDay(d.day)}
          </span>
        ))}
      </div>
    </div>
  )
}

export function AdminDashboard({ stats, extra, series, recent, items, top, topGuests, reported, contacts, fileUploadEnabled, audioEnabled, itemTypes, designs, hourly, totalGuests, totalFiles, totalFileBytes }: { stats: AdminStats; extra: AdminExtraStats; series: AdminDay[]; recent: AdminSofreh[]; items: AdminItem[]; top: AdminTopSofreh[]; topGuests: TopGuest[]; reported: AdminItem[]; contacts: ContactMessage[]; fileUploadEnabled: boolean; audioEnabled: boolean; itemTypes: ItemKindCount[]; designs: DesignCount[]; hourly: HourlyData; totalGuests: number; totalFiles: number; totalFileBytes: number }) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [busyAll, setBusyAll] = useState(false)
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<SofrehFilter>("all")
  const [results, setResults] = useState<AdminSofreh[] | null>(null)
  const [searchTotal, setSearchTotal] = useState(0)
  const [searching, setSearching] = useState(false)
  const [onlyUnread, setOnlyUnread] = useState(false)
  const [contactQuery, setContactQuery] = useState("")
  const [moreItems, setMoreItems] = useState<AdminItem[]>([])
  const [busyMoreItems, setBusyMoreItems] = useState(false)
  const [moreContacts, setMoreContacts] = useState<ContactMessage[]>([])
  const [busyMoreContacts, setBusyMoreContacts] = useState(false)
  const [moreReported, setMoreReported] = useState<AdminItem[]>([])
  const [busyMoreReported, setBusyMoreReported] = useState(false)
  const [busyReport, setBusyReport] = useState<string | null>(null)
  const [fileUpload, setFileUpload] = useState(fileUploadEnabled)
  const [busyFile, setBusyFile] = useState(false)
  const [audio, setAudio] = useState(audioEnabled)
  const [busyAudio, setBusyAudio] = useState(false)

  // hourly activity: scope chips, top 5 busiest hours, hour drill-down
  const [hourScope, setHourScope] = useState<HourlyScope>("today")
  const [hourData, setHourData] = useState(hourly)
  const [busyHour, setBusyHour] = useState(false)
  const [selHour, setSelHour] = useState<number | null>(null)
  const [hourRows, setHourRows] = useState<AdminItem[]>([])
  const [hourTotal, setHourTotal] = useState(0)
  const [busyHourItems, setBusyHourItems] = useState(false)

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

  const refresh = () => startRefresh(() => router.refresh())

  // Server-side sofreh search (debounced). Empty query + "all" filter shows the
  // initial recent list as before; anything else searches all sofrehs.
  useEffect(() => {
    const qq = query.trim()
    if (qq === "" && filter === "all") {
      setResults(null)
      setSearchTotal(0)
      return
    }
    let cancelled = false
    setSearching(true)
    const t = setTimeout(async () => {
      const res = await fetch(`/api/admin/search?q=${encodeURIComponent(qq)}&filter=${filter}&limit=30&offset=0`).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (cancelled) return
      setSearching(false)
      if (!res?.ok || !data) return
      setResults(data.rows)
      setSearchTotal(data.total)
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [query, filter])

  async function loadMoreSofrehs() {
    const shown = results ?? recent
    setSearching(true)
    const res = await fetch(`/api/admin/search?q=${encodeURIComponent(query.trim())}&filter=${filter}&limit=30&offset=${shown.length}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setSearching(false)
    if (!res?.ok || !data) return
    setResults([...shown, ...data.rows])
    setSearchTotal(data.total)
  }

  async function loadMoreItems() {
    setBusyMoreItems(true)
    const res = await fetch(`/api/admin/more?kind=items&limit=30&offset=${items.length + moreItems.length}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyMoreItems(false)
    if (!res?.ok || !data) return
    setMoreItems([...moreItems, ...data.rows])
  }

  async function loadMoreContacts() {
    setBusyMoreContacts(true)
    const res = await fetch(`/api/admin/more?kind=contacts&limit=30&offset=${contacts.length + moreContacts.length}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyMoreContacts(false)
    if (!res?.ok || !data) return
    setMoreContacts([...moreContacts, ...data.rows])
  }

  async function loadMoreReported() {
    setBusyMoreReported(true)
    const res = await fetch(`/api/admin/more?kind=reported&limit=30&offset=${reported.length + moreReported.length}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyMoreReported(false)
    if (!res?.ok || !data) return
    setMoreReported([...moreReported, ...data.rows])
  }

  async function dismissReported(id: string) {
    setBusyReport(id)
    await fetch("/api/admin/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, reported: false }) }).catch(() => null)
    setBusyReport(null)
    refresh()
  }

  async function toggleFileUpload() {
    setBusyFile(true)
    const res = await fetch("/api/admin/file-upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !fileUpload }) }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyFile(false)
    if (!res?.ok || !data?.ok) return
    setFileUpload(data.enabled)
    refresh()
  }

  async function toggleAudio() {
    setBusyAudio(true)
    const res = await fetch("/api/admin/audio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !audio }) }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyAudio(false)
    if (!res?.ok || !data?.ok) return
    setAudio(data.enabled)
    refresh()
  }

  async function markRead(id: string, read: boolean) {
    setBusyId(id)
    await fetch("/api/admin/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, read }) }).catch(() => null)
    setBusyId(null)
    refresh()
  }

  async function markAllRead() {
    setBusyAll(true)
    await fetch("/api/admin/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ all: true }) }).catch(() => null)
    setBusyAll(false)
    refresh()
  }

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => null)
    refresh()
  }

  const shownSofrehs = results ?? recent
  const allItems = [...items, ...moreItems]
  const allContacts = [...contacts, ...moreContacts]
  const allReported = [...reported, ...moreReported]
  const cq = contactQuery.trim()
  const shownContacts = allContacts.filter((c) => (!onlyUnread || !c.read) && (cq === "" || c.contact.includes(cq) || c.message.includes(cq)))
  const seriesItems = series.reduce((n, d) => n + d.items, 0)
  const seriesSofrehs = series.reduce((n, d) => n + d.sofrehs, 0)

  const tiles = [
    ["سفره‌ها", stats.sofrehs, fa(stats.sofrehsToday) + " امروز · " + deltaHint(stats.sofrehsToday, extra.sofrehsYesterday)],
    ["چیدنی‌ها گذاشته‌شده", stats.items, fa(stats.itemsToday) + " امروز · " + deltaHint(stats.itemsToday, extra.itemsYesterday)],
    ["افراد امروز", stats.peopleToday, "روی همه‌ی سفره‌ها"],
    ["پیام‌های نخونده", stats.unread, "از " + fa(stats.contacts) + " پیام"],
  ] as const

  return (
    <main className="mx-auto w-full max-w-5xl px-5 pt-6 pb-16">
      <header className="flex h-10 items-center justify-between gap-2">
        <h1 className="text-xl font-bold">مدیریت سفره‌مو بچین</h1>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" loading={refreshing} onClick={refresh}>
            به‌روزرسانی
          </Button>
          <Button variant="ghost" size="sm" onClick={logout}>
            خروج
          </Button>
        </div>
      </header>

      <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map(([label, n, hint]) => (
          <div key={label} className="rounded-2xl border bg-card p-4">
            <p className="text-2xl font-extrabold tabular-nums">{fa(n)}</p>
            <p className="mt-1 text-sm text-muted-foreground">{label}</p>
            <p className={cn("mt-0.5 text-xs", n > 0 ? "text-gold" : "text-muted-foreground/70")}>{hint}</p>
          </div>
        ))}
      </section>

      <section className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border md:grid-cols-4">
        {[
          ["۷ روز اخیر", fa(stats.sofrehsWeek) + " سفره · " + fa(stats.itemsWeek) + " چیدنی"],
          ["میانگین هر سفره", fa(stats.avgItems) + " چیدنی"],
          ["سفره‌های چندصفحه‌ای", fa(stats.fullPages)],
          ["کل صفحه‌ها", fa(stats.pages)],
        ].map(([label, value]) => (
          <div key={label} className="bg-card px-4 py-3">
            <p className="text-sm font-medium tabular-nums">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        ))}
      </section>

      <section className="mt-3 flex items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">ضمیمه کردن فایل روی سفره</p>
          <p className="text-xs text-muted-foreground">مهمون‌ها موقع چیدن، روی سفره‌ی خودت فایل ضمیمه کنن.</p>
        </div>
        <Button variant={fileUpload ? "secondary" : "outline"} size="sm" loading={busyFile} onClick={toggleFileUpload}>
          {fileUpload ? "فعال" : "غیرفعال"}
        </Button>
      </section>

      <section className="mt-3 flex items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">ضبط پیام صوتی روی سفره</p>
          <p className="text-xs text-muted-foreground">مهمون‌ها موقع چیدن، کنار هدیه‌شون یه پیام صوتی بذارن.</p>
        </div>
        <Button variant={audio ? "secondary" : "outline"} size="sm" loading={busyAudio} onClick={toggleAudio}>
          {audio ? "فعال" : "غیرفعال"}
        </Button>
      </section>

      {/* ── second summary row ── */}
      <section className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border md:grid-cols-3">
        {[
          ["مهمون یکتا", fa(totalGuests) + " نفر · " + fa(extra.guestsToday) + " امروز"],
          ["فایل ضمیمه", fa(totalFiles) + " فایل"],
          ["حجم فایل‌ها", humanSize(totalFileBytes)],
        ].map(([label, value]) => (
          <div key={label} className="bg-card px-4 py-3">
            <p className="text-sm font-medium tabular-nums">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        ))}
      </section>

      {/* ── third summary row: empty, reported, legacy, files, photos ── */}
      <section className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border md:grid-cols-3">
        {[
          ["سفره‌های خالی", fa(extra.emptySofrehs)],
          ["گزارش‌شده", fa(extra.reportedItems) + " چیدنی"],
          ["سفره‌های قدیمی", fa(extra.legacySofrehs)],
          ["سفره‌های رمزدار", fa(extra.e2eSofrehs)],
          ["سفره‌های فایل‌دار", fa(extra.sofrehsWithFiles)],
          ["عکس‌های سفره", fa(extra.photoCount) + " عکس · " + humanSize(extra.photoBytes)],
        ].map(([label, value]) => (
          <div key={label} className="bg-card px-4 py-3">
            <p className="text-sm font-medium tabular-nums">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        ))}
      </section>

      {/* ── item type distribution + design popularity ── */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border bg-card p-4">
          <h2 className="text-lg font-bold">نوع چیدنی‌ها</h2>
          <p className="mb-4 text-xs text-muted-foreground">توزیع چیدنی‌ها بر اساس نوع</p>
          <DonutChart data={itemTypes} total={stats.items} />
        </section>

        <section className="rounded-2xl border bg-card p-4">
          <h2 className="text-lg font-bold">طرح سفره‌ها</h2>
          <p className="mb-4 text-xs text-muted-foreground">محبوبیت طرح‌های فرش</p>
          <DesignBars data={designs} total={Math.max(1, designs.reduce((s, d) => s + d.n, 0))} />
        </section>
      </div>

      {/* ── hourly activity ── */}
      <section className="mt-6 rounded-2xl border bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold">فعالیت ساعتی</h2>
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
          <HourlyChart data={hourData.hours} caption={`مجموع ${fa(hourData.total)} چیدنی ${HOUR_SCOPE_NOUN[hourScope]} (به وقت تهران)`} selected={selHour} onSelect={selectHour} />
        </div>
        {selHour !== null && (
          <div className="mt-4">
            <h3 className="text-sm font-bold">چیدنی‌های ساعت {hourRange(selHour)}</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">{fa(hourTotal)} مورد {HOUR_SCOPE_NOUN[hourScope]}</p>
            {hourRows.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">{busyHourItems ? "…" : "موردی نیست."}</p>
            ) : (
              <ul className="mt-3 divide-y rounded-2xl border bg-card">
                {hourRows.map((it) => (
                  <li key={it.id}>
                    <Link href={"/s/" + it.sofrehId} className="flex items-center gap-3 px-3 py-2.5 transition hover:bg-muted/60">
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
      </section>

      <section className="mt-8 rounded-2xl border bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold">۱۴ روز اخیر</h2>
          <p className="text-sm text-muted-foreground">
            {fa(seriesSofrehs)} سفره · {fa(seriesItems)} چیدنی
          </p>
        </div>
        <MultiLineChart series={series} />
      </section>

      {top.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-bold">پرشورترین سفره‌ها</h2>
          <p className="mt-1 text-xs text-muted-foreground">بیشترین چیدنی</p>
          <ol className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {top.map((s, i) => (
              <li key={s.id} className="flex items-center gap-3 rounded-xl border bg-card p-3">
                <span className="font-extrabold text-xl tabular-nums text-gold/60 min-w-[1.5rem]">{fa(i + 1)}</span>
                <div className="min-w-0">
                  <Link href={"/s/" + s.id} className="truncate text-sm font-medium hover:text-gold block">
                    سفره‌ی {s.name}
                  </Link>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {fa(s.items)} چیدنی{s.pages > 1 && " · " + fa(s.pages) + " صفحه"}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {topGuests.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-bold">پرفعال‌ترین مهمون‌ها</h2>
          <p className="mt-1 text-xs text-muted-foreground">بیشترین چیدنی</p>
          <ol className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {topGuests.map((g, i) => (
              <li key={g.guest + i} className="flex items-center gap-3 rounded-xl border bg-card p-3">
                <span className="font-extrabold text-xl tabular-nums text-gold/60 min-w-[1.5rem]">{fa(i + 1)}</span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{g.guest}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">{fa(g.n)} چیدنی</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <section className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold">سفره‌های اخیر</h2>
            <span className="text-xs text-muted-foreground">{results !== null ? fa(shownSofrehs.length) + " از " + fa(searchTotal) + " سفره" : fa(recent.length) + " سفره"}</span>
          </div>
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="جست‌وجوی اسم سفره" className="mt-3 h-9" />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(Object.keys(FILTER_LABELS) as SofrehFilter[]).map((f) => (
              <Button key={f} variant={filter === f ? "secondary" : "ghost"} size="sm" onClick={() => setFilter(f)}>
                {FILTER_LABELS[f]}
              </Button>
            ))}
          </div>
          {shownSofrehs.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{results === null ? "هنوز سفره‌ای ساخته نشده." : "سفره‌ای پیدا نشد."}</p>
          ) : (
            <ul className="mt-3 divide-y rounded-2xl border bg-card">
              {shownSofrehs.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Link href={"/s/" + s.id} className="truncate font-medium hover:text-gold">
                        سفره‌ی {s.name}
                      </Link>
                      {s.pages > 1 && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{fa(s.pages)} صفحه</span>}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {designName(s.design)} · ساخته‌شده {when(s.created_at)}
                    </p>
                  </div>
                  <div className="shrink-0 text-end">
                    <p className="text-sm tabular-nums">{fa(s.items)} چیدنی</p>
                    <p className="text-[11px] text-muted-foreground">آخرین: {when(s.last)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {(results === null ? recent.length < stats.sofrehs : shownSofrehs.length < searchTotal) && (
            <Button variant="outline" size="sm" loading={searching} onClick={loadMoreSofrehs} className="mt-3 w-full">
              نمایش بیشتر
            </Button>
          )}
        </section>

        <section className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold">آخرین چیدنی‌ها</h2>
            <span className="text-xs text-muted-foreground">{fa(allItems.length)} مورد</span>
          </div>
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
          {allItems.length < stats.items && (
            <Button variant="outline" size="sm" loading={busyMoreItems} onClick={loadMoreItems} className="mt-3 w-full">
              نمایش بیشتر
            </Button>
          )}
        </section>
      </div>

      {extra.reportedItems > 0 && (
        <section className="mt-10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">چیدنی‌های گزارش‌شده</h2>
            <span className="text-xs text-muted-foreground">
              {fa(allReported.length)} از {fa(extra.reportedItems)} مورد
            </span>
          </div>
          {allReported.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">موردی نیست.</p>
          ) : (
            <ul className="mt-3 divide-y rounded-2xl border bg-card">
              {allReported.map((it) => (
                <li key={it.id} className="flex items-center gap-3 px-3 py-2.5">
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
                  <Button variant="ghost" size="sm" loading={busyReport === it.id} onClick={() => dismissReported(it.id)}>
                    نادیده گرفتن
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {allReported.length < extra.reportedItems && (
            <Button variant="outline" size="sm" loading={busyMoreReported} onClick={loadMoreReported} className="mt-3 w-full">
              نمایش بیشتر
            </Button>
          )}
        </section>
      )}

      <section className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">
            پیام‌های ارتباط
            {stats.unread > 0 && <span className="ms-2 text-sm font-medium text-gold">{fa(stats.unread)} نخونده</span>}
          </h2>
          <div className="flex items-center gap-1">
            <Button variant={onlyUnread ? "secondary" : "ghost"} size="sm" onClick={() => setOnlyUnread((v) => !v)}>
              فقط نخونده‌ها
            </Button>
            {stats.unread > 0 && (
              <Button variant="ghost" size="sm" loading={busyAll} onClick={markAllRead}>
                همه خوانده شد
              </Button>
            )}
          </div>
        </div>
        <Input value={contactQuery} onChange={(e) => setContactQuery(e.target.value)} placeholder="جست‌وجوی اسم یا متن پیام" className="mt-3 h-9" />
        {allContacts.length < stats.contacts && (
          <p className="mt-2 text-xs text-muted-foreground">
            نمایش {fa(allContacts.length)} پیام آخر از مجموع {fa(stats.contacts)} پیام
          </p>
        )}
        {shownContacts.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">{allContacts.length === 0 ? "هنوز پیامی نیومده." : "پیامی پیدا نشد."}</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {shownContacts.map((c) => (
              <li key={c.id} className={cn("rounded-2xl border bg-card p-4", c.read ? "opacity-70" : "border-gold/40")}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 text-sm text-muted-foreground">
                    <span className="text-foreground">{c.contact || "بی‌نام"}</span>
                    <span className="mx-2">·</span>
                    {when(c.created_at)}
                  </div>
                  <Button variant="ghost" size="sm" loading={busyId === c.id} onClick={() => markRead(c.id, !c.read)}>
                    {c.read ? "نخونده" : "خونده شد"}
                  </Button>
                </div>
                <p className="mt-2 text-[15px] leading-7 whitespace-pre-wrap">{c.message}</p>
              </li>
            ))}
          </ul>
        )}
        {cq === "" && allContacts.length < stats.contacts && (
          <Button variant="outline" size="sm" loading={busyMoreContacts} onClick={loadMoreContacts} className="mt-3 w-full">
            نمایش بیشتر
          </Button>
        )}
      </section>
    </main>
  )
}
