"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useAdminApp, ADMIN_SEGMENTS } from "@/components/admin/app"
import { useTransition } from "react"
import { ChevronLeft, ExternalLink, LogOut, Moon, PanelRight, RefreshCw, Sun } from "lucide-react"

import { Logo } from "@/components/logo"
import { Button } from "@/components/ui/button"

const TITLES: Record<string, { title: string; sub: string }> = {
  "": { title: "خلاصه", sub: "نمای کلی سفره‌ها و فعالیت امروز" },
  sofrehs: { title: "سفره‌ها", sub: "جست‌وجو و مرور همه‌ی سفره‌ها" },
  gallery: { title: "گالری", sub: "عکس‌های آپلودشده‌ی سفره‌ها" },
  activity: { title: "فعالیت", sub: "چیدنی‌ها به تفکیک ساعت و روز" },
  traffic: { title: "آمار بازدید", sub: "بازدیدهای سایت از اومامی" },
  referrals: { title: "مرجع‌ها", sub: "سفره‌ها از کجا اومدن؛ گراف و لیست زنجیره‌ها" },
  contacts: { title: "پیام‌ها", sub: "پیام‌های ارتباط و جواب داخل اپ" },
  settings: { title: "تنظیمات", sub: "قابلیت‌های سفره" },
}

export function AdminHeader({ slug, onToggleSidebar, collapsed, theme, onToggleTheme }: { slug: string; onToggleSidebar?: () => void; collapsed?: boolean; theme?: "dark" | "light"; onToggleTheme?: () => void }) {
  const router = useRouter()
  const { route, refresh } = useAdminApp()
  const [refreshing, startRefresh] = useTransition()
  const section = ADMIN_SEGMENTS[route]
  const { title, sub } = TITLES[section] ?? TITLES[""]

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => null)
    router.refresh()
  }

  return (
    <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md lg:top-3 lg:rounded-t-2xl">
      <div className="mx-auto flex h-14 w-full max-w-[1400px] items-center gap-2 px-4 sm:px-6 lg:px-7">
        <Link href={`/${slug}`} prefetch={false} className="flex shrink-0 items-center gap-2 lg:hidden" aria-label="مدیریت سفره‌مو بچین">
          <Logo className="size-8" />
        </Link>
        {onToggleSidebar && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="hidden lg:inline-flex"
            onClick={onToggleSidebar}
            aria-label={collapsed ? "باز کردن منو" : "جمع کردن منو"}
            title={collapsed ? "باز کردن منو" : "جمع کردن منو"}
          >
            <PanelRight />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
            پنل مدیریت
            <ChevronLeft className="size-3" />
            <span className="font-medium text-foreground">{title}</span>
          </p>
          <h1 className="truncate text-base leading-6 font-extrabold">{title}</h1>
        </div>
        <span className="hidden max-w-64 truncate text-xs text-muted-foreground xl:block">{sub}</span>
        {onToggleTheme && (
          <Button variant="ghost" size="icon-sm" onClick={onToggleTheme} aria-label={theme === "dark" ? "حالت روشن" : "حالت تیره"} title={theme === "dark" ? "حالت روشن" : "حالت تیره"}>
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" render={<Link href="/" prefetch={false} target="_blank" />} aria-label="مشاهده‌ی سایت" title="مشاهده‌ی سایت">
          <ExternalLink />
        </Button>
        <Button variant="ghost" size="icon-sm" loading={refreshing} onClick={() => startRefresh(() => refresh())} aria-label="به‌روزرسانی" title="به‌روزرسانی">
          {!refreshing && <RefreshCw />}
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={logout} aria-label="خروج" title="خروج">
          <LogOut />
        </Button>
      </div>
    </header>
  )
}
