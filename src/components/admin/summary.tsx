"use client"

import { fa } from "@/components/sofreh"
import type { AdminExtraStats, AdminStats } from "@/lib/db"
import { cn } from "@/lib/utils"
import { deltaHint } from "@/components/admin/common"

export function SummaryPage({ slug, stats, extra, totalGuests }: { slug: string; stats: AdminStats; extra: AdminExtraStats; totalGuests: number }) {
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
    </div>
  )
}
