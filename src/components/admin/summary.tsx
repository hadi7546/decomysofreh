"use client"

import { memo, useEffect, useState } from "react"
import { useVisiblePoll } from "./use-visible-poll"
import { useAdminApp } from "./app"
import { DashboardTasks } from "./dashboard-tasks"
import Link from "next/link"
import { AudioLines, ChevronLeft, Cpu, Files, Gauge, Gift, HardDrive, Images, Layers, MemoryStick, Share2, Trophy, Users, Video, Zap } from "lucide-react"

import { fa } from "@/lib/format"
import { Badge } from "@/components/ui/badge"
import { humanSize } from "@/lib/catalog"
import type { AdminDay, AdminExtraStats, AdminItem, AdminStats, AdminTopSofreh, DesignCount, ItemKindCount, ReferralStats, StorageStats, TopGuest, ServerMetrics, AdminRates, RateWindow } from "@/lib/types"
import { ActivityChart, DesignBars, DonutChart } from "@/components/admin/charts"
import { DESIGN_TINT, deltaOf, designName } from "@/components/admin/common"
import { ItemFeedRow, ProgressBar, RankBadge, SectionCard, StatCard } from "@/components/admin/primitives"
import { cn } from "@/lib/utils"

export function SummaryPage({
  slug,
  stats,
  extra,
  totalGuests,
  storage,
  itemTypes,
  designs,
  top,
  topGuests,
  referrals,
  series,
  recent,
  server,
  rates: initialRates,
  computedAt,
}: {
  slug: string
  stats: AdminStats
  extra: AdminExtraStats
  totalGuests: number
  storage: StorageStats
  itemTypes: ItemKindCount[]
  designs: DesignCount[]
  top: AdminTopSofreh[]
  topGuests: TopGuest[]
  referrals: ReferralStats
  series: AdminDay[]
  recent: AdminItem[]
  server: ServerMetrics
  rates: AdminRates
  computedAt?: number
}) {
  const { setUnread, counts, refresh, role } = useAdminApp()
  useEffect(() => {
    // First snapshot still computing, or snapshot stale and a
    // background refresh was kicked by this load: refetch until
    // the fresh snapshot lands.
    const age = computedAt ? Date.now() - computedAt : Infinity
    if (age < 300_000) return
    const t = setTimeout(() => { void refresh() }, computedAt ? 20_000 : 4000)
    return () => clearTimeout(t)
  }, [computedAt, refresh])
  const [tab, setTab] = useState("overview")
  const [update, setUpdate] = useState<AdminRates | null>(null)
  const [offline, setOffline] = useState(false)
  const rates = update && update.at > initialRates.at ? update : initialRates
  useVisiblePoll(async signal => {
    const res = await fetch("/api/page/admin/rates", { signal }).catch(() => null)
    if (res?.status === 404) return window.location.reload()
    const next: AdminRates | null = res?.ok ? await res.json().catch(() => null) : null
    if (signal.aborted) return
    setOffline(!next)
    if (next) {
      setUpdate(next)
      setUnread(next.unread)
      setUnread(next.unreadOrders, true)
    }
  }, 25_000)
  const liveSofrehs = rates.count ?? stats.sofrehs
  const liveItems = rates.itemsTotal ?? stats.items
  const liveGuests = rates.totalGuests ?? totalGuests
  if (role === "analyst" || !server) {
    return (
      <div className="space-y-4">
        {offline && <button className="text-sm text-gold" onClick={refresh}>به‌روزرسانی ناموفق · تلاش دوباره</button>}
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard label="سفره‌ها" value={fa(liveSofrehs)} icon={Layers} tone={2} delta={deltaOf(rates.sofrehsToday, extra.sofrehsYesterday)} hint={fa(rates.sofrehsToday) + " امروز"} />
          <StatCard label="چیدنی‌ها" value={fa(liveItems)} icon={Gift} delta={deltaOf(rates.itemsToday, extra.itemsYesterday)} hint={fa(rates.itemsToday) + " امروز"} />
          <StatCard label="مهمانان یکتا" value={fa(liveGuests)} icon={Users} tone={3} />
          <StatCard label="پیام‌های صوتی" value={fa(rates.audioCount)} icon={AudioLines} tone={4} />
        </section>
        <OverviewCharts series={series} itemTypes={itemTypes} total={stats.items} />
        <SectionCard title="طرح سفره‌ها">
          <DesignBars data={designs} total={Math.max(1, designs.reduce((s, d) => s + d.n, 0))} />
        </SectionCard>
      </div>
    )
  }
  const liveAudio = rates.audioCount ?? storage.audio.count
  const liveAvg = liveSofrehs > 0 ? Math.round((liveItems / liveSofrehs) * 10) / 10 : stats.avgItems
  const fa2 = (n: number) => n.toLocaleString("fa-IR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const gb = (n: number) => fa2(n / 1024 ** 3) + " گیگ"
  const loadTone =
    server.load[0] > server.cores * 1.5
      ? "border-red-500/40 bg-red-500/5 text-red-400"
      : server.load[0] >= server.cores * 0.85
        ? "border-foreground/25 bg-muted text-foreground"
        : "border-border bg-muted text-muted-foreground"
  const memPct = server.memTotal > 0 ? Math.round((server.memUsed / server.memTotal) * 100) : 0
  const storageRows = [
    { label: "عکس‌های سفره", icon: Images, countText: fa(storage.photos.count) + " عکس", bytes: storage.photos.bytes },
    { label: "پیام‌های صوتی", icon: AudioLines, countText: fa(storage.audio.count) + " پیام", bytes: storage.audio.bytes },
    { label: "ویدیوهای روی سرور", icon: Video, countText: fa(storage.video?.count ?? 0) + " ویدیو", bytes: storage.video?.bytes ?? 0 },
    { label: "فایل‌های ضمیمه", icon: Files, countText: fa(storage.files.count) + " فایل", bytes: storage.files.bytes },
  ]
  const storageTotal = storage.photos.bytes + storage.audio.bytes + storage.files.bytes + (storage.video?.bytes ?? 0)
  const voiceShare = liveItems > 0 ? Math.round((liveAudio / liveItems) * 100) : 0
  const referredShare = referrals.total > 0 ? Math.round((referrals.referred / referrals.total) * 100) : 0
  const usernameShare = extra.usersTotal > 0 ? Math.round((extra.usersWithUsername / extra.usersTotal) * 1000) / 10 : 0

  const facts: [string, string][] = [
    ["۷ روز اخیر", fa(stats.sofrehsWeek) + " سفره · " + fa(stats.itemsWeek) + " چیدنی"],
    ["کل صفحه‌ها", fa(stats.pages)],
    ["سفره‌های چندصفحه‌ای", fa(stats.fullPages)],
    ["سفره‌های خالی", fa(extra.emptySofrehs)],
    ["سفره‌های فایل‌دار", fa(extra.sofrehsWithFiles)],
    ["سفره‌های رمزدار", fa(extra.e2eSofrehs)],
    ["سفره‌های قدیمی", fa(extra.legacySofrehs)],
    ["کاربرهای دارای نام کاربری", fa(usernameShare) + "٪ · " + fa(extra.usersWithUsername) + " از " + fa(extra.usersTotal)],
    ["میانگین چیدنی در هر سفره", fa(liveAvg)],
    ["پیام‌های ارتباط", fa(stats.contacts) + " پیام · " + fa(counts.unread) + " نخونده"],
  ]

  const today = rates.sofrehsToday ?? stats.sofrehsToday
  const itemsToday = rates.itemsToday ?? stats.itemsToday
  return (
    <div className="space-y-4 lg:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-4 sm:gap-6" role="group" aria-label="گزارش‌های داشبورد">
          {[["overview", "نمای کلی"], ["details", "آمار و برترین‌ها"], ["server", "وضعیت سرور"]].map(([key, title]) => (
            <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}
              className="border-b-2 border-transparent pb-2 text-[13px] font-medium text-muted-foreground hover:text-foreground aria-pressed:border-gold aria-pressed:font-bold aria-pressed:text-gold sm:text-sm">
              {title}
            </button>
          ))}
        </div>
        {tab === "overview" && <span role="status" className="flex items-center gap-2 pb-1 text-xs text-muted-foreground">
          <span className={cn("size-2 rounded-full", offline ? "bg-destructive" : "bg-(--chart-2)")} />
          {offline ? "به‌روزرسانی ناموفق" : computedAt ? "آمار تا " + new Date(computedAt).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" }) : "در حال محاسبه آمار…"}
          {offline && <button className="font-bold text-gold" onClick={refresh}>تلاش دوباره</button>}
        </span>}
      </div>
      {tab === "overview" && <>
        <DashboardTasks rates={rates} server={server} onServer={() => setTab("server")} />
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:gap-5" aria-label="شاخص‌های اصلی">
          <StatCard label="سفره‌ها" value={fa(liveSofrehs)} icon={Layers} tone={2}
            delta={deltaOf(today, extra.sofrehsYesterday)} hint={fa(today) + " امروز"}
            spark={series.slice(-14).map(d => d.sofrehs)} sparkColor="var(--chart-2)" />
          <StatCard label="چیدنی‌ها" value={fa(liveItems)} icon={Gift}
            delta={deltaOf(itemsToday, extra.itemsYesterday)} hint={fa(itemsToday) + " امروز"}
            spark={series.slice(-14).map(d => d.items)} />
          <StatCard label="مهمانان یکتا" value={fa(liveGuests)} icon={Users} tone={3}
            hint={fa(rates.peopleToday ?? extra.guestsToday) + " مهمان فعال امروز"} />
          <StatCard label="پیام‌های صوتی" value={fa(liveAudio)} icon={AudioLines} tone={4}
            hint={fa(voiceShare) + "٪ از چیدنی‌ها · " + humanSize(storage.audio.bytes)} />
        </section>
        <OverviewCharts slug={slug} series={series} itemTypes={itemTypes} total={stats.items} />
        <RatesSection rates={rates} />
        <RecentItems slug={slug} recent={recent} />
      </>}
      {tab === "server" && <>
        <SectionCard title="وضعیت سرور" description="لود، پردازنده و حافظه در لحظه‌ی باز شدن صفحه">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
            <div className={cn("rounded-xl border px-4 py-3", loadTone)}>
              <p className="flex items-center gap-1.5 text-[13px] font-medium">
                <Gauge className="size-4" /> لود سرور
              </p>
              <p className="mt-1 text-[24px] leading-8 font-extrabold break-words tabular-nums sm:text-[28px]">{fa2(server.load[0])}</p>
              <p className="mt-1 text-xs opacity-80 tabular-nums">
                ۵ دقیقه {fa2(server.load[1])} · ۱۵ دقیقه {fa2(server.load[2])} · {fa(server.cores)} هسته
              </p>
            </div>
            <div className="rounded-xl border px-4 py-3">
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
                <Cpu className="size-4 text-gold" /> مصرف CPU
              </p>
              <p className="mt-1 text-[24px] leading-8 font-extrabold break-words tabular-nums sm:text-[28px]">
                {fa(Math.round(server.containerCpuPct ?? server.hostCpuPct))}٪
              </p>
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                {server.containerCpuPct != null ? "اپ" : "سرور"} · کل سرور {fa(Math.round(server.hostCpuPct))}٪
                {server.cpuCap != null && " · سقف اپ " + fa2(server.cpuCap) + " هسته"}
              </p>
            </div>
            <div className="rounded-xl border px-4 py-3">
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
                <MemoryStick className="size-4 text-gold" /> مصرف رم
              </p>
              <p className="mt-1 text-[24px] leading-8 font-extrabold break-words tabular-nums sm:text-[28px]">{fa(memPct)}٪</p>
              <ProgressBar value={server.memUsed} max={Math.max(1, server.memTotal)} className="mt-2" />
              <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                {gb(server.memUsed)} از {gb(server.memTotal)} · اپ {humanSize(server.rss)}
              </p>
            </div>
          </div>
        </SectionCard>
          <SectionCard
            title="فضای ذخیره‌سازی"
            description={storage.source === "s3" ? "عکس، صدا و فایل از باکت و ویدیو از دیسک سرور" : "فایل‌های روی دیسک سرور"}
            action={<HardDrive className="size-5 text-muted-foreground" />}
          >
            {rates.tasks?.diskUsed != null && <div className="mb-4 space-y-2 text-xs">
              <p>مصرف کل دیسک سرور · {fa(rates.tasks.diskUsed)}٪</p>
              <ProgressBar value={rates.tasks.diskUsed} max={100} />
            </div>}
            <ul className="divide-y">
              {storageRows.map((row) => {
                const Icon = row.icon
                return (
                  <li key={row.label} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg border bg-muted/40 text-gold">
                      <Icon className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{row.label}</span>
                      <span className="block text-xs text-muted-foreground tabular-nums">{row.countText}</span>
                    </span>
                    <span className="text-sm font-bold whitespace-nowrap tabular-nums">{humanSize(row.bytes)}</span>
                  </li>
                )
              })}
            </ul>
            <div className="mt-4 flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2.5 text-sm">
              <span className="text-muted-foreground">مجموع حجم</span>
              <span className="font-extrabold tabular-nums">{humanSize(storageTotal)}</span>
            </div>
          </SectionCard>
      </>}
      {tab === "details" && <>
        <section className="grid gap-4 lg:grid-cols-2">
          <SectionCard title="طرح سفره‌ها" description="محبوبیت طرح‌های فرش و عکس دلخواه">
            <DesignBars data={designs} total={Math.max(1, designs.reduce((s, d) => s + d.n, 0))} />
          </SectionCard>
          <SectionCard title="آمار کلی" description="عددهای کلیدی سفره‌ها و پیام‌ها">
            <dl className="divide-y">
              {facts.map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-3 py-2 first:pt-0 last:pb-0">
                  <dt className="text-[13px] text-muted-foreground">{label}</dt>
                  <dd className="text-[13px] font-bold whitespace-nowrap tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </SectionCard>
        </section>
        <section aria-label="برترین‌ها" className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:gap-5 xl:grid-cols-2">
          <SectionCard title="پرشورترین سفره‌ها" description="بیشترین چیدنی" action={<Trophy className="size-5 text-gold" />}>
            {top.length === 0 ? (
              <p className="text-sm text-muted-foreground">هنوز سفره‌ای ساخته نشده.</p>
            ) : (
              <ol className="space-y-1">
                {top.map((s, i) => (
                  <li key={s.id}>
                    <Link href={"/s/" + s.id} prefetch={false} className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/50">
                      <RankBadge rank={i + 1} />
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-sm font-medium">سفره‌ی {s.name}</span>
                          <Badge variant="outline" className={cn("hidden sm:inline-flex", DESIGN_TINT[s.design])}>
                            {designName(s.design)}
                          </Badge>
                          {s.pages > 1 && <Badge variant="secondary">{fa(s.pages)} صفحه</Badge>}
                        </span>
                        <ProgressBar value={s.items} max={top[0].items} className="mt-1.5 max-w-56" />
                      </span>
                      <span className="shrink-0 text-sm font-bold tabular-nums">
                        {fa(s.items)} <span className="text-xs font-normal text-muted-foreground">چیدنی</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </SectionCard>

          <SectionCard title="پرفعال‌ترین مهمون‌ها" description="بیشترین چیدنی روی سفره‌های دیگران">
            {topGuests.length === 0 ? (
              <p className="text-sm text-muted-foreground">هنوز مهمونی چیدنی نذاشته.</p>
            ) : (
              <ol className="space-y-1">
                {topGuests.map((g, i) => (
                  <li key={g.guest + i} className="flex items-center gap-3 rounded-lg px-2 py-2">
                    <RankBadge rank={i + 1} />
                    <span className="grid size-9 shrink-0 place-items-center rounded-full border border-gold/25 bg-gold/10 text-sm font-extrabold text-gold">
                      {[...g.guest.trim()][0] ?? "؟"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{g.guest}</span>
                      <ProgressBar value={g.n} max={topGuests[0].n} className="mt-1.5 max-w-56" />
                    </span>
                    <span className="shrink-0 text-sm font-bold tabular-nums">
                      {fa(g.n)} <span className="text-xs font-normal text-muted-foreground">چیدنی</span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </SectionCard>
        </section>

        <SectionCard
          title="مرجع سفره‌های جدید"
          description="سفره‌ها از کجا ساخته شدن؛ سفره‌های قبل از شروع این شمارش، مستقیم حساب می‌شن"
          action={
            <Link href={`/${slug}/referrals`} prefetch={false} className="inline-flex items-center gap-1 rounded-lg border border-gold/30 bg-gold/10 px-2.5 py-1.5 text-xs font-bold text-gold transition hover:bg-gold/20">
              <Share2 className="size-4" />
              گراف کامل
            </Link>
          }
        >
          <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-2">
            <div>
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
                <span className="text-sm text-muted-foreground">
                  از سفره‌ی دیگه{" "}
                  <span className="text-lg font-extrabold text-foreground tabular-nums">{fa(referrals.referred)}</span>{" "}
                  <span className="tabular-nums">({fa(referredShare)}٪)</span>
                </span>
                <span className="text-sm text-muted-foreground">
                  مستقیم <span className="text-lg font-extrabold text-foreground tabular-nums">{fa(referrals.direct)}</span>{" "}
                  <span className="tabular-nums">({fa(referrals.total > 0 ? 100 - referredShare : 0)}٪)</span>
                </span>
              </div>
              <ProgressBar value={referrals.referred} max={Math.max(1, referrals.total)} className="mt-3" />
              <p className="mt-2 text-xs text-muted-foreground">از مجموع {fa(referrals.total)} سفره</p>
            </div>
            <div>
              <p className="mb-1 text-[13px] font-bold">سفره‌هایی که بیشترین سفره‌ی جدید آوردن</p>
              {referrals.top.length === 0 ? (
                <p className="py-2 text-sm text-muted-foreground">هنوز سفره‌ای از روی سفره‌ی دیگه ساخته نشده.</p>
              ) : (
                <ol className="space-y-1">
                  {referrals.top.map((r, i) => (
                    <li key={r.id}>
                      <Link href={"/s/" + r.id} prefetch={false} className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/50">
                        <RankBadge rank={i + 1} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">سفره‌ی {r.name || "بدون نام"}</span>
                          <ProgressBar value={r.n} max={referrals.top[0].n} className="mt-1.5 max-w-56" />
                        </span>
                        <span className="shrink-0 text-sm font-bold tabular-nums">
                          {fa(r.n)} <span className="text-xs font-normal text-muted-foreground">سفره‌ی جدید</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </SectionCard>
      </>}
    </div>
  )
}

// Static reports do not need to re-render with every live rate sample.
const OverviewCharts = memo(function OverviewCharts({ slug, series, itemTypes, total }: {
  slug?: string; series: AdminDay[]; itemTypes: ItemKindCount[]; total: number
}) {
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
      <SectionCard
        title="روند فعالیت روزانه"
        action={slug &&
          <Link href={`/${slug}/activity`} prefetch={false} className="inline-flex items-center gap-1 text-xs font-medium text-gold hover:underline">
            جزئیات فعالیت
            <ChevronLeft className="size-3.5" />
          </Link>
        }
      >
        <ActivityChart series={series} height={220} />
      </SectionCard>
      <SectionCard title="سهم چیدنی‌ها" action={<span className="text-xs text-muted-foreground">{fa(itemTypes.length)} نوع</span>}>
        <DonutChart data={itemTypes} total={total} />
      </SectionCard>
    </section>
  )
})

const RecentItems = memo(function RecentItems({ slug, recent }: { slug: string; recent: AdminItem[] }) {
  return (
    <SectionCard
      title="آخرین چیدنی‌ها"
      description="تازه‌ترین هدیه‌هایی که روی سفره‌ها گذاشته شدن"
      action={
        <Link href={`/${slug}/activity`} prefetch={false} className="inline-flex items-center gap-1 text-xs font-medium text-gold hover:underline">
          همه‌ی فعالیت
          <ChevronLeft className="size-3.5" />
        </Link>
      }
    >
      {recent.length === 0 ? (
        <p className="text-sm text-muted-foreground">هنوز چیدنی‌ای گذاشته نشده.</p>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-x-6 md:grid-cols-2">
          {recent.map((it) => (
            <ItemFeedRow key={it.id} item={it} />
          ))}
        </div>
      )}
    </SectionCard>
  )
})

function faRate(n: number) {
  const digits = n >= 100 ? 0 : n >= 10 ? 1 : 2
  return n.toLocaleString("fa-IR", { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

function faDuration(sec: number) {
  if (sec < 90) return fa(Math.max(1, Math.round(sec))) + " ثانیه"
  const min = sec / 60
  if (min < 90) return fa(Math.round(min)) + " دقیقه"
  const hour = min / 60
  if (hour < 48) {
    const h = Math.floor(hour)
    const m = Math.round((hour - h) * 60)
    return fa(h) + " ساعت" + (m > 0 ? " و " + fa(m) + " دقیقه" : "")
  }
  return fa(Math.round(hour / 24)) + " روز"
}

function RatesSection({ rates }: { rates: AdminRates }) {
  const limited = rates.maxSofrehs > 0
  const [windowKey, setWindowKey] = useState<keyof RateWindow>("perMin")
  const windows: [keyof RateWindow, string][] = [
    ["perMin", "در دقیقه"], ["perSec", "در ثانیه"], ["count1m", "۱ دقیقه اخیر"], ["count5m", "۵ دقیقه اخیر"], ["count60m", "۱ ساعت اخیر"],
  ]
  const rows = [
    { label: "درخواست‌های سرور", icon: Zap, rate: rates.requests },
    { label: "چیدنی جدید", icon: Gift, rate: rates.items },
    { label: "سفره جدید", icon: Layers, rate: rates.sofrehs },
  ]
  return (
    <SectionCard title="نرخ فعالیت و ظرفیت"
      action={<select aria-label="بازه نرخ فعالیت" value={windowKey} onChange={e => setWindowKey(e.target.value as keyof RateWindow)}
        className="rounded-lg border bg-background px-2 py-1.5 text-xs">
        {windows.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>}>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 sm:divide-x">
        {rows.map(({ label, icon: Icon, rate }) => (
          <div key={label} className="sm:ps-3 sm:first:ps-0">
            <p className="flex items-center gap-2 text-xs text-muted-foreground"><Icon className="size-4 text-gold" />{label}</p>
            <p className="mt-1.5 text-xl font-extrabold tabular-nums">{windowKey.startsWith("per") ? faRate(rate[windowKey]) : fa(rate[windowKey])}</p>
          </div>
        ))}
        <div className="sm:ps-3">
          <p className="flex flex-wrap justify-between gap-1 text-xs text-muted-foreground">
            ظرفیت سفره‌ها
            <span className="font-bold text-foreground">{fa(rates.count)} {limited && "از " + fa(rates.maxSofrehs)}</span>
          </p>
          {limited && <ProgressBar value={rates.count} max={rates.maxSofrehs} className="my-2" />}
          <p className={cn("mt-1.5 text-xs", rates.full ? "text-destructive" : "text-muted-foreground")}>
            {!limited ? "بدون محدودیت" : rates.full ? "ظرفیت تکمیل است" : fa(rates.remaining) + " باقی‌مانده" +
              (rates.etaSeconds == null ? " · نرخ ساخت صفر است" : " · حدود " + faDuration(rates.etaSeconds) + " تا تکمیل")}
          </p>
        </div>
      </div>
      {windowKey.startsWith("per") && <p className="mt-3 text-[11px] text-muted-foreground">بر اساس میانگین ۵ دقیقه اخیر</p>}
    </SectionCard>
  )
}
