"use client"

import Link from "next/link"
import { ExternalLinkIcon, TrendingDownIcon, TrendingUpIcon } from "lucide-react"

import { fa } from "@/components/sofreh"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { humanSize } from "@/lib/catalog"
import type {
  AdminDay,
  AdminExtraStats,
  AdminSofreh,
  AdminStats,
  AdminTopSofreh,
  DesignCount,
  ItemKindCount,
  StorageStats,
  TopGuest,
} from "@/lib/db"
import { DesignBars, DonutChart } from "@/components/admin-charts"
import { ChartAreaInteractive } from "@/components/admin/charts"
import { designName, when } from "@/components/admin/common"

function deltaBadge(today: number, yesterday: number) {
  const up = today >= yesterday
  const Icon = up ? TrendingUpIcon : TrendingDownIcon
  const label =
    yesterday === 0
      ? "+" + fa(today)
      : (today >= yesterday ? "+" : "−") + fa(Math.abs(Math.round(((today - yesterday) / yesterday) * 100))) + "٪"
  return (
    <Badge variant="outline">
      <Icon />
      <span dir="ltr">{label}</span>
    </Badge>
  )
}

function trendFooter(today: number, yesterday: number, subtext: string) {
  const up = today >= yesterday
  const Icon = up ? TrendingUpIcon : TrendingDownIcon
  return (
    <CardFooter className="flex-col items-start gap-1.5 text-sm">
      <div className="line-clamp-1 flex gap-2 font-medium">
        {up ? "روند صعودی نسبت به دیروز" : "روند نزولی نسبت به دیروز"} <Icon className="size-4" />
      </div>
      <div className="text-muted-foreground">{subtext}</div>
    </CardFooter>
  )
}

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
  series,
  recent,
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
  series: AdminDay[]
  recent: AdminSofreh[]
}) {
  const voiceShare = stats.items > 0 ? Math.round((storage.audio.count / stats.items) * 100) : 0

  return (
    <>
      {(extra.reportedItems > 0 || stats.unread > 0) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border bg-card px-4 py-3 text-sm shadow-sm">
          {extra.reportedItems > 0 && (
            <Link href={`/${slug}/reported`} className="font-medium hover:underline">
              {fa(extra.reportedItems)} چیدنی گزارش‌شده
            </Link>
          )}
          {extra.reportedItems > 0 && stats.unread > 0 && <span className="text-muted-foreground">·</span>}
          {stats.unread > 0 && (
            <Link href={`/${slug}/contacts`} className="font-medium hover:underline">
              {fa(stats.unread)} پیام نخونده
            </Link>
          )}
          <span className="ms-auto text-xs text-muted-foreground">
            کل {fa(stats.sofrehs)} سفره · {fa(stats.items)} چیدنی · میانگین {fa(stats.avgItems)} چیدنی در هر سفره
          </span>
        </div>
      )}

      {/* SectionCards, dashboard-01 style */}
      <div className="grid grid-cols-1 gap-4 *:data-[slot=card]:bg-gradient-to-t *:data-[slot=card]:from-primary/5 *:data-[slot=card]:to-card dark:*:data-[slot=card]:bg-card @xl/main:grid-cols-2 @5xl/main:grid-cols-4">
        <Card className="@container/card">
          <CardHeader>
            <CardDescription>سفره‌ها</CardDescription>
            <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl">{fa(stats.sofrehs)}</CardTitle>
            <CardAction>{deltaBadge(stats.sofrehsToday, extra.sofrehsYesterday)}</CardAction>
          </CardHeader>
          {trendFooter(
            stats.sofrehsToday,
            extra.sofrehsYesterday,
            fa(stats.sofrehsToday) + " سفره امروز · " + fa(stats.sofrehsWeek) + " در ۷ روز اخیر",
          )}
        </Card>
        <Card className="@container/card">
          <CardHeader>
            <CardDescription>چیدنی‌ها</CardDescription>
            <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl">{fa(stats.items)}</CardTitle>
            <CardAction>{deltaBadge(stats.itemsToday, extra.itemsYesterday)}</CardAction>
          </CardHeader>
          {trendFooter(
            stats.itemsToday,
            extra.itemsYesterday,
            fa(stats.itemsToday) + " چیدنی امروز · " + fa(stats.itemsWeek) + " در ۷ روز اخیر",
          )}
        </Card>
        <Card className="@container/card">
          <CardHeader>
            <CardDescription>مهمون یکتا</CardDescription>
            <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl">{fa(totalGuests)}</CardTitle>
            <CardAction>
              <Badge variant="outline">
                <TrendingUpIcon /><span dir="ltr">+{fa(extra.guestsToday)}</span>
              </Badge>
            </CardAction>
          </CardHeader>
          <CardFooter className="flex-col items-start gap-1.5 text-sm">
            <div className="line-clamp-1 flex gap-2 font-medium">
              {fa(stats.peopleToday)} نفر امروز روی سفره‌ها <TrendingUpIcon className="size-4" />
            </div>
            <div className="text-muted-foreground">میانگین {fa(stats.avgItems)} چیدنی در هر سفره</div>
          </CardFooter>
        </Card>
        <Card className="@container/card">
          <CardHeader>
            <CardDescription>پیام‌های صوتی</CardDescription>
            <CardTitle className="text-2xl font-semibold tabular-nums @[250px]/card:text-3xl">{fa(storage.audio.count)}</CardTitle>
            <CardAction>
              <Badge variant="outline">{humanSize(storage.audio.bytes)}</Badge>
            </CardAction>
          </CardHeader>
          <CardFooter className="flex-col items-start gap-1.5 text-sm">
            <div className="line-clamp-1 flex gap-2 font-medium">
              {fa(voiceShare)}٪ چیدنی‌ها صدا دارن <TrendingUpIcon className="size-4" />
            </div>
            <div className="text-muted-foreground">
              {fa(stats.unread)} پیام نخونده از {fa(stats.contacts)} پیام
            </div>
          </CardFooter>
        </Card>
      </div>

      <ChartAreaInteractive series={series} />

      <Card>
        <CardHeader>
          <CardTitle>سفره‌های اخیر</CardTitle>
          <CardDescription>آخرین سفره‌های فعال</CardDescription>
          <CardAction>
            <Button variant="outline" size="sm" render={<Link href={`/${slug}/sofrehs`} />}>
              همه‌ی سفره‌ها
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="ps-6">سفره</TableHead>
                <TableHead>طرح</TableHead>
                <TableHead>چیدنی</TableHead>
                <TableHead>صفحه</TableHead>
                <TableHead>ساخته‌شده</TableHead>
                <TableHead>آخرین فعالیت</TableHead>
                <TableHead className="pe-6 text-end">
                  <span className="sr-only">مشاهده</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recent.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="ps-6">
                    <div className="flex items-center gap-3">
                      <Avatar className="size-8">
                        <AvatarFallback>{s.name.slice(0, 1)}</AvatarFallback>
                      </Avatar>
                      <Link href={"/s/" + s.id} className="font-medium hover:underline">
                        سفره‌ی {s.name}
                      </Link>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{designName(s.design)}</Badge>
                  </TableCell>
                  <TableCell className="tabular-nums">{fa(s.items)}</TableCell>
                  <TableCell className="tabular-nums">{fa(s.pages)}</TableCell>
                  <TableCell className="text-muted-foreground">{when(s.created_at)}</TableCell>
                  <TableCell className="text-muted-foreground">{when(s.last)}</TableCell>
                  <TableCell className="pe-6 text-end">
                    <Button variant="ghost" size="icon" className="size-8" render={<Link href={"/s/" + s.id} aria-label={"مشاهده‌ی سفره‌ی " + s.name} />}>
                      <ExternalLinkIcon />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {recent.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 ps-6 text-center text-muted-foreground">
                    هنوز سفره‌ای ساخته نشده.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>آمار کلی</CardTitle>
          <CardDescription>
            ذخیره‌سازی از {storage.source === "s3" ? "باکت S3" : "دیسک سرور"} خوانده می‌شود
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-4">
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
              <div key={label} className="space-y-1">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>توزیع نوع چیدنی‌ها</CardTitle>
            <CardDescription>توزیع چیدنی‌ها بر اساس نوع</CardDescription>
          </CardHeader>
          <CardContent>
            <DonutChart data={itemTypes} total={stats.items} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>طرح سفره‌ها</CardTitle>
            <CardDescription>محبوبیت طرح‌های فرش</CardDescription>
          </CardHeader>
          <CardContent>
            <DesignBars data={designs} total={Math.max(1, designs.reduce((s, d) => s + d.n, 0))} />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>برترین‌ها · پرشورترین سفره‌ها</CardTitle>
            <CardDescription>بیشترین چیدنی</CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            <Table>
              <TableBody>
                {top.map((s, i) => (
                  <TableRow key={s.id}>
                    <TableCell className="w-10 ps-6 tabular-nums text-muted-foreground">{fa(i + 1)}</TableCell>
                    <TableCell>
                      <Link href={"/s/" + s.id} className="font-medium hover:underline">
                        سفره‌ی {s.name}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{designName(s.design)}</Badge>
                    </TableCell>
                    <TableCell className="pe-6 text-end tabular-nums">
                      {fa(s.items)} چیدنی{s.pages > 1 && " · " + fa(s.pages) + " صفحه"}
                    </TableCell>
                  </TableRow>
                ))}
                {top.length === 0 && (
                  <TableRow>
                    <TableCell className="h-24 ps-6 text-center text-muted-foreground">داده‌ای نیست.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>برترین‌ها · پرفعال‌ترین مهمون‌ها</CardTitle>
            <CardDescription>بیشترین چیدنی</CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            <Table>
              <TableBody>
                {topGuests.map((g, i) => (
                  <TableRow key={g.guest + i}>
                    <TableCell className="w-10 ps-6 tabular-nums text-muted-foreground">{fa(i + 1)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar className="size-8">
                          <AvatarFallback>{g.guest.slice(0, 1)}</AvatarFallback>
                        </Avatar>
                        <span className="font-medium">{g.guest}</span>
                      </div>
                    </TableCell>
                    <TableCell className="pe-6 text-end tabular-nums">{fa(g.n)} چیدنی</TableCell>
                  </TableRow>
                ))}
                {topGuests.length === 0 && (
                  <TableRow>
                    <TableCell className="h-24 ps-6 text-center text-muted-foreground">داده‌ای نیست.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </>
  )
}
