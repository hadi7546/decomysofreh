"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useTransition } from "react"
import { ExternalLink, LogOut, RefreshCw } from "lucide-react"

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

export function AdminHeader({ slug }: { slug: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const [refreshing, startRefresh] = useTransition()
  const section = pathname.replace(`/${slug}`, "").replace(/^\//, "")
  const { title, sub } = TITLES[section] ?? TITLES[""]

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => null)
    router.refresh()
  }

  return (
    <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-[1400px] items-center gap-3 px-4 sm:px-6 lg:px-8">
        <Link href={`/${slug}`} prefetch={false} className="flex shrink-0 items-center gap-2 lg:hidden" aria-label="مدیریت سفره‌مو بچین">
          <Logo className="size-8" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg leading-6 font-extrabold">{title}</h1>
          <p className="hidden truncate text-xs text-muted-foreground sm:block">{sub}</p>
        </div>
        <Button variant="ghost" size="sm" render={<Link href="/" prefetch={false} target="_blank" />}>
          <ExternalLink />
          <span className="hidden sm:inline">مشاهده‌ی سایت</span>
        </Button>
        <Button variant="ghost" size="sm" loading={refreshing} onClick={() => startRefresh(() => router.refresh())}>
          {!refreshing && <RefreshCw />}
          <span className="hidden sm:inline">به‌روزرسانی</span>
        </Button>
        <Button variant="ghost" size="sm" onClick={logout}>
          <LogOut />
          <span className="hidden sm:inline">خروج</span>
        </Button>
      </div>
    </header>
  )
}
