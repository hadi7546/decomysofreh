"use client"

import Link from "next/link"

import { fa } from "@/components/sofreh"
import { humanSize } from "@/lib/catalog"
import type { AdminExtraStats, AdminStats, AdminTopSofreh, DesignCount, ItemKindCount, StorageStats, TopGuest } from "@/lib/db"
import { cn } from "@/lib/utils"
import { DesignBars, DonutChart } from "@/components/admin-charts"
import { SectionHead, deltaHint } from "@/components/admin/common"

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
}) {
  const tiles = [
    ["سفره‌ها", stats.sofrehs, fa(stats.sofrehsToday) + " امروز · " + deltaHint(stats.sofrehsToday, extra.sofrehsYesterday)],
    ["چیدنی‌ها گذاشته‌شده", stats.items, fa(stats.itemsToday) + " امروز · " + deltaHint(stats.itemsToday, extra.itemsYesterday)],
    ["افراد امروز", stats.peopleToday, "روی همه‌ی سفره‌ها"],
    ["پیام‌های نخونده", stats.unread, "از " + fa(stats.contacts) + " پیام"],
  ] as const

  return (
    <div>
      <h1 className="mb-4 text-xl font-bold">خلاصه</h1>
      <section className="overflow-hidden rounded-2xl border bg-card">
        <div className="grid grid-cols-2 gap-px bg-border md:grid-cols-4">
          {tiles.map(([label, n, hint]) => (
            <div key={label} className="bg-card p-4">
              <p className="text-2xl font-extrabold tabular-nums">{fa(n)}</p>
              <p className="mt-1 text-sm text-muted-foreground">{label}</p>
              <p className={cn("mt-0.5 text-xs", n > 0 ? "text-gold" : "text-muted-foreground/70")}>{hint}</p>
            </div>
          ))}
        </div>
        {(extra.reportedItems > 0 || stats.unread > 0) && (
          <div className="border-t bg-gold/5 px-4 py-2.5 text-sm">
            {extra.reportedItems > 0 && (
              <a href={`/${slug}/reported`} className="font-medium text-gold hover:underline">
                {fa(extra.reportedItems)} چیدنی گزارش‌شده
              </a>
            )}
            {extra.reportedItems > 0 && stats.unread > 0 && <span className="mx-2 text-muted-foreground">·</span>}
            {stats.unread > 0 && (
              <a href={`/${slug}/contacts`} className="font-medium text-gold hover:underline">
                {fa(stats.unread)} پیام نخونده
              </a>
            )}
          </div>
        )}
        <div className="border-t px-4 py-2.5 text-xs text-muted-foreground">
          کل {fa(stats.sofrehs)} سفره · {fa(stats.items)} چیدنی · {fa(totalGuests)} مهمون یکتا · میانگین {fa(stats.avgItems)} چیدنی در هر سفره
        </div>
      </section>

      <div className="mt-10">
        <SectionHead title="آمار کلی" />
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-3 lg:grid-cols-4">
          {[
            ["۷ روز اخیر", fa(stats.sofrehsWeek) + " سفره · " + fa(stats.itemsWeek) + " چیدنی"],
            ["سفره‌های چندصفحه‌ای", fa(stats.fullPages)],
            ["کل صفحه‌ها", fa(stats.pages)],
            ["مهمون یکتا", fa(totalGuests) + " نفر · " + fa(extra.guestsToday) + " امروز"],
            ["عکس‌های سفره", fa(storage.photos.count) + " عکس · " + humanSize(storage.photos.bytes)],
            ["پیام‌های صوتی", fa(storage.audio.count) + " پیام · " + humanSize(storage.audio.bytes)],
            ["فایل‌های ضمیمه", fa(storage.files.count) + " فایل · " + humanSize(storage.files.bytes)],
            ["سفره‌های فایل‌دار", fa(extra.sofrehsWithFiles)],
            ["سفره‌های خالی", fa(extra.emptySofrehs)],
            ["گزارش‌شده", fa(extra.reportedItems) + " چیدنی"],
            ["سفره‌های قدیمی", fa(extra.legacySofrehs)],
            ["سفره‌های رمزدار", fa(extra.e2eSofrehs)],
          ].map(([label, value]) => (
            <div key={label} className="bg-card px-4 py-3">
              <p className="text-sm font-medium tabular-nums">{value}</p>
              <p className="text-xs text-muted-foreground">{label}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-10">
        <SectionHead title="توزیع" />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border bg-card p-4">
            <h2 className="text-base font-bold">نوع چیدنی‌ها</h2>
            <p className="mb-4 text-xs text-muted-foreground">توزیع چیدنی‌ها بر اساس نوع</p>
            <DonutChart data={itemTypes} total={stats.items} />
          </div>

          <div className="rounded-2xl border bg-card p-4">
            <h2 className="text-base font-bold">طرح سفره‌ها</h2>
            <p className="mb-4 text-xs text-muted-foreground">محبوبیت طرح‌های فرش</p>
            <DesignBars data={designs} total={Math.max(1, designs.reduce((s, d) => s + d.n, 0))} />
          </div>
        </div>
      </div>

      <div className="mt-10">
        <SectionHead title="برترین‌ها" />
        {top.length > 0 && (
          <div>
            <h2 className="text-base font-bold">پرشورترین سفره‌ها</h2>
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
          </div>
        )}

        {topGuests.length > 0 && (
          <div className="mt-6">
            <h2 className="text-base font-bold">پرفعال‌ترین مهمون‌ها</h2>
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
          </div>
        )}
      </div>
    </div>
  )
}
