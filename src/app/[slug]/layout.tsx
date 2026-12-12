import type { ReactNode } from "react"
import Link from "next/link"
import { CircleAlert, Mail } from "lucide-react"

import { ItemArt } from "@/components/art/items"
import { AdminHeader } from "@/components/admin/header"
import { AdminNav } from "@/components/admin/nav"
import { fa } from "@/components/sofreh"
import { adminSignedIn, isAdminPath } from "@/lib/admin"
import { adminExtraStats, adminStats } from "@/lib/db"

export default async function AdminLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params
  // Outside the admin (wrong slug, or not signed in) the pages render bare,
  // exactly like today: the login form, or a plain 404.
  if (!isAdminPath(slug) || !(await adminSignedIn())) return <>{children}</>
  const stats = adminStats()
  const extra = adminExtraStats()
  const alerts = extra.reportedItems + stats.unread

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-e bg-card/50 lg:flex">
        <Link href={`/${slug}`} className="flex items-center gap-2.5 px-5 pt-5 pb-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-gold/25 bg-gold/10">
            <ItemArt kind="pomegranate" className="size-7" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[15px] leading-5 font-extrabold">سفره‌مو بچین</span>
            <span className="block text-[11px] text-muted-foreground">پنل مدیریت</span>
          </span>
        </Link>
        <div className="flex-1 overflow-y-auto px-3 pb-4">
          <AdminNav slug={slug} reported={extra.reportedItems} unread={stats.unread} variant="sidebar" />
        </div>
        <div className="border-t p-3">
          {alerts > 0 ? (
            <div className="space-y-1.5 rounded-lg border border-gold/30 bg-gold/5 px-3 py-2.5 text-xs">
              {extra.reportedItems > 0 && (
                <Link href={`/${slug}/reported`} className="flex items-center gap-2 font-medium text-gold hover:underline">
                  <CircleAlert className="size-3.5 shrink-0" />
                  {fa(extra.reportedItems)} چیدنی گزارش‌شده
                </Link>
              )}
              {stats.unread > 0 && (
                <Link href={`/${slug}/contacts`} className="flex items-center gap-2 font-medium text-gold hover:underline">
                  <Mail className="size-3.5 shrink-0" />
                  {fa(stats.unread)} پیام نخونده
                </Link>
              )}
            </div>
          ) : (
            <p className="rounded-lg bg-muted/50 px-3 py-2.5 text-center text-xs text-muted-foreground">همه‌چیز آرومه</p>
          )}
          <p className="mt-3 px-1 text-center text-[11px] text-muted-foreground/70 tabular-nums">
            {fa(stats.sofrehs)} سفره · {fa(stats.items)} چیدنی
          </p>
        </div>
      </aside>

      {/* Content column */}
      <div className="min-w-0">
        <AdminHeader slug={slug} />
        <main className="mx-auto w-full max-w-[1400px] px-4 py-5 pb-28 sm:px-6 lg:px-8 lg:py-7 lg:pb-12">{children}</main>
      </div>

      {/* Mobile bottom nav */}
      <AdminNav slug={slug} reported={extra.reportedItems} unread={stats.unread} variant="bottom" />
    </div>
  )
}
