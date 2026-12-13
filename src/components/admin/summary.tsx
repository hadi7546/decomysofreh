"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { AudioLines, ChartColumn, ChevronLeft, Cpu, Files, Gauge, Gift, HardDrive, Images, Layers, Mail, MemoryStick, Share2, Timer, Trophy, Users, Zap } from "lucide-react"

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
}) {
  // Live top row: poll the rates endpoint every 10s and swap the
  // numbers in place. The rates section below reads the same state,
  // so there is one poll for the whole page.
  const [rates, setRates] = useState(initialRates)
  useEffect(() => {
    let live = true
    const tick = () =>
      fetch("/api/page/admin/rates")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => live && d && setRates(d))
        .catch(() => {})
    const timer = setInterval(tick, 10_000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [])
  const liveSofrehs = rates.count ?? stats.sofrehs
  const liveItems = rates.itemsTotal ?? stats.items
  const liveGuests = rates.totalGuests ?? totalGuests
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
    { label: "فایل‌های ضمیمه", icon: Files, countText: fa(storage.files.count) + " فایل", bytes: storage.files.bytes },
  ]
  const storageTotal = storage.photos.bytes + storage.audio.bytes + storage.files.bytes
  const voiceShare = liveItems > 0 ? Math.round((liveAudio / liveItems) * 100) : 0
  const referredShare = referrals.total > 0 ? Math.round((referrals.referred / referrals.total) * 100) : 0

  const facts: [string, string][] = [
    ["۷ روز اخیر", fa(stats.sofrehsWeek) + " سفره · " + fa(stats.itemsWeek) + " چیدنی"],
    ["کل صفحه‌ها", fa(stats.pages)],
    ["سفره‌های چندصفحه‌ای", fa(stats.fullPages)],
    ["سفره‌های خالی", fa(extra.emptySofrehs)],
    ["سفره‌های فایل‌دار", fa(extra.sofrehsWithFiles)],
    ["سفره‌های رمزدار", fa(extra.e2eSofrehs)],
    ["سفره‌های قدیمی", fa(extra.legacySofrehs)],
    ["میانگین چیدنی در هر سفره", fa(stats.avgItems)],
    ["پیام‌های ارتباط", fa(stats.contacts) + " پیام · " + fa(stats.unread) + " نخونده"],
  ]

  return (
    <div className="space-y-4 lg:space-y-5">
      {(rates.unread ?? stats.unread) > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-gold/35 bg-gold/5 px-4 py-3 text-sm">
          <span className="font-bold text-gold">نیاز به رسیدگی</span>
          {(rates.unread ?? stats.unread) > 0 && (
            <Link href={`/${slug}/contacts`} prefetch={false} className="inline-flex items-center gap-1.5 font-medium hover:text-gold">
              <Mail className="size-4 text-gold" />
              {fa(rates.unread ?? stats.unread)} پیام نخونده
              <ChevronLeft className="size-3.5 text-muted-foreground" />
            </Link>
          )}
        </div>
      )}

      <section className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 lg:gap-4 xl:grid-cols-4" aria-label="شاخص‌های اصلی">
        <StatCard
          label="سفره‌ها"
          value={fa(liveSofrehs)}
          icon={Layers}
          delta={deltaOf(rates.sofrehsToday ?? stats.sofrehsToday, extra.sofrehsYesterday)}
          hint={fa(rates.sofrehsToday ?? stats.sofrehsToday) + " امروز" + (rates.maxSofrehs > 0 ? " · سقف " + fa(rates.maxSofrehs) : "")}
          spark={series.slice(-14).map((d) => d.sofrehs)}
          sparkColor="var(--chart-2)"
          footer={
            rates.maxSofrehs > 0 ? (
              <div className="mt-3 border-t pt-3">
                <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
                  <span>ظرفیت</span>
                  <span className="font-bold text-foreground tabular-nums">
                    {fa(liveSofrehs)} از {fa(rates.maxSofrehs)}
                    {liveSofrehs >= rates.maxSofrehs ? " · پر" : ""}
                  </span>
                </div>
                <ProgressBar value={liveSofrehs} max={rates.maxSofrehs} />
              </div>
            ) : undefined
          }
        />
        <StatCard
          label="چیدنی‌ها"
          value={fa(liveItems)}
          icon={Gift}
          delta={deltaOf(rates.itemsToday ?? stats.itemsToday, extra.itemsYesterday)}
          hint={fa(rates.itemsToday ?? stats.itemsToday) + " امروز"}
          spark={series.slice(-14).map((d) => d.items)}
        />
        <StatCard
          label="مهمون یکتا"
          value={fa(liveGuests)}
          icon={Users}
          hint={fa(rates.peopleToday ?? extra.guestsToday) + " مهمون امروز · " + fa(rates.peopleToday ?? stats.peopleToday) + " نفر چیدن"}
          footer={
            <div className="mt-3 border-t pt-3 text-xs text-muted-foreground">
              میانگین <span className="font-bold text-foreground tabular-nums">{fa(liveAvg)}</span> چیدنی در هر سفره
            </div>
          }
        />
        <StatCard
          label="پیام‌های صوتی"
          value={fa(liveAudio)}
          icon={AudioLines}
          hint={humanSize(storage.audio.bytes) + " حجم"}
          footer={
            <div className="mt-3 border-t pt-3">
              <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
                <span>سهم از چیدنی‌ها</span>
                <span className="font-bold text-foreground tabular-nums">{fa(voiceShare)}٪</span>
              </div>
              <ProgressBar value={liveAudio} max={Math.max(1, liveItems)} />
            </div>
          }
        />
      </section>

      <RatesSection rates={rates} />

      <section className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:gap-5 xl:grid-cols-3">
        <SectionCard
          title="نمودار فعالیت"
          description="چیدنی‌ها و سفره‌های ساخته‌شده در هر روز"
          className="xl:col-span-2"
          action={
            <Link href={`/${slug}/activity`} prefetch={false} className="inline-flex items-center gap-1 text-xs font-medium text-gold hover:underline">
              جزئیات فعالیت
              <ChevronLeft className="size-3.5" />
            </Link>
          }
        >
          <ActivityChart series={series} />
        </SectionCard>

        <SectionCard title="نوع چیدنی‌ها" description="توزیع چیدنی‌ها بر اساس نوع">
          <DonutChart data={itemTypes} total={stats.items} />
        </SectionCard>
      </section>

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

      <Link
        href={`/${slug}/traffic`}
        prefetch={false}
        className="flex items-center gap-2.5 rounded-2xl border bg-card px-4 py-3.5 text-sm font-bold transition-all duration-150 hover:border-gold/35 hover:text-gold active:scale-[0.99]"
      >
        <ChartColumn className="size-5 text-gold" />
        آمار بازدید سایت
        <span className="text-xs font-normal text-muted-foreground">بازدیدکننده، صفحات برتر و ارجاع‌دهنده‌ها</span>
        <ChevronLeft className="ms-auto size-4 text-muted-foreground" />
      </Link>

      <section className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:gap-5 xl:grid-cols-3">
        <SectionCard title="طرح سفره‌ها" description="محبوبیت طرح‌های فرش و عکس دلخواه">
          <DesignBars data={designs} total={Math.max(1, designs.reduce((s, d) => s + d.n, 0))} />
        </SectionCard>

        <SectionCard
          title="فضای ذخیره‌سازی"
          description={storage.source === "s3" ? "فایل‌های ذخیره‌شده در باکت" : "فایل‌های روی دیسک سرور"}
          action={<HardDrive className="size-5 text-muted-foreground" />}
        >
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
    </div>
  )
}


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

function RateCard({ label, icon: Icon, rate }: { label: string; icon: typeof Zap; rate: RateWindow }) {
  return (
    <div className="min-w-0 rounded-xl border px-4 py-3">
      <p className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
        <Icon className="size-4 shrink-0" /> {label}
      </p>
      <p className="mt-1 text-[24px] leading-8 font-extrabold break-words tabular-nums sm:text-[28px]">
        {faRate(rate.perSec)} <span className="text-sm font-medium text-muted-foreground">در ثانیه</span>
      </p>
      <p className="mt-1 text-sm font-bold tabular-nums">
        {faRate(rate.perMin)} <span className="text-xs font-normal text-muted-foreground">در دقیقه</span>
      </p>
      <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
        ۱ دقیقه {fa(rate.count1m)} · ۵ دقیقه {fa(rate.count5m)} · ۱ ساعت {fa(rate.count60m)}
      </p>
    </div>
  )
}

// Live rates: polls the admin rates endpoint every 10s and swaps the
// numbers in place, no page reload. Per-second/minute figures are
// the 5 minute average from the backend.
function RatesSection({ rates }: { rates: AdminRates }) {
  const etaText =
    rates.maxSofrehs <= 0
      ? "محدودیت نداریم"
      : rates.full
        ? "پر شده"
        : rates.etaSeconds != null
          ? "حدود " + faDuration(rates.etaSeconds) + " دیگه"
          : "نرخ ساخت صفره"
  return (
    <SectionCard title="نرخ‌ها و ظرفیت" description="میانگین ۵ دقیقه‌ی اخیر؛ هر ۱۰ ثانیه به‌روز می‌شه">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="min-w-0 rounded-xl border px-4 py-3">
          <p className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
            <Timer className="size-4" /> رسیدن به سقف ظرفیت
          </p>
          <p className="mt-1 text-[24px] leading-8 font-extrabold break-words tabular-nums sm:text-[28px]">{etaText}</p>
          <p className="mt-1 text-sm font-bold tabular-nums">
            {rates.maxSofrehs > 0 ? (
              <>
                {fa(rates.remaining)} <span className="text-xs font-normal text-muted-foreground">سفره مونده</span>
              </>
            ) : (
              <span className="text-xs font-normal text-muted-foreground">سقفی گذاشته نشده</span>
            )}
          </p>
          <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
            {fa(rates.count)} سفره{rates.maxSofrehs > 0 ? " از سقف " + fa(rates.maxSofrehs) : ""} · ساخت {faRate(rates.sofrehs.perMin)} در دقیقه
          </p>
          {rates.maxSofrehs > 0 && <ProgressBar value={rates.count} max={rates.maxSofrehs} className="mt-2" />}
        </div>
        <RateCard label="رکوئست به بک‌اند" icon={Zap} rate={rates.requests} />
        <RateCard label="چیدنی" icon={Gift} rate={rates.items} />
        <RateCard label="سفره‌ی جدید" icon={Layers} rate={rates.sofrehs} />
      </div>
    </SectionCard>
  )
}
