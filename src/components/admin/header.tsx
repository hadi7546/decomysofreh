"use client"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useAdminApp, ADMIN_SEGMENTS } from "@/components/admin/app"
import { useGroups } from "@/components/admin/nav"
import { useEffect, useState, useTransition } from "react"
import { ChevronLeft, ExternalLink, LogOut, Moon, RefreshCw, Search, Sun } from "lucide-react"
import { Logo } from "@/components/logo"
import { Button } from "@/components/ui/button"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { cn } from "@/lib/utils"

const TITLES: Record<string, { title: string; sub: string }> = {
  "": { title: "خلاصه", sub: "نمای کلی سفره‌ها و فعالیت امروز" },
  sofrehs: { title: "سفره‌ها", sub: "جست‌وجو و مرور همه‌ی سفره‌ها" },
  gallery: { title: "گالری", sub: "عکس‌های آپلودشده‌ی سفره‌ها" },
  activity: { title: "فعالیت", sub: "چیدنی‌ها به تفکیک ساعت و روز" },
  traffic: { title: "آمار بازدید", sub: "بازدیدهای سایت از اومامی" },
  referrals: { title: "مرجع‌ها", sub: "سفره‌ها از کجا اومدن؛ گراف و لیست زنجیره‌ها" },
  contacts: { title: "پیام‌ها", sub: "پیام‌های ارتباط و جواب داخل اپ" },
  settings: { title: "تنظیمات", sub: "قابلیت‌های سفره" },
  paid: { title: "چیدنی‌های پولی", sub: "آیتم‌های خاص، قیمت‌ها و سفارش‌های دارمت" },
  items: { title: "چیدنی‌ها", sub: "اسم، ترتیب، فعال بودن و هنر چیدنی‌ها" },
  gifts: { title: "هدیه‌ها", sub: "لینک‌های هدیهٔ چیدنی‌های پولی" },
  donations: { title: "دونیت‌ها", sub: "دونیت‌های دارمت و پیام‌هاشون" },
  claims: { title: "تأیید پرداخت", sub: "خریدار فقط ایمیل داده؛ تأیید یا ردش کن" },
  users: { title: "کاربرها", sub: "هر کاربر و سفره‌هاش، چیدنی‌ها و پیام‌هاش" },
}

export function AdminHeader({ slug, theme, onToggleTheme, unread = 0 }: { slug: string; theme?: "dark" | "light"; onToggleTheme?: () => void; unread?: number }) {
  const router = useRouter()
  const { route, refresh, navigate } = useAdminApp()
  const [refreshing, startRefresh] = useTransition()
  const [palette, setPalette] = useState(false)
  const [query, setQuery] = useState("")
  const section = ADMIN_SEGMENTS[route]
  const { title, sub } = TITLES[section] ?? TITLES[""]
  const items = useGroups(slug, unread).flatMap((g) => g.items).filter((i) => i.label.includes(query.trim()))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p) }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => null)
    router.refresh()
  }

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur sm:px-6 lg:px-7">
      <SidebarTrigger className="-ms-1" />
      <Separator orientation="vertical" className="me-1 hidden h-4 sm:block" />
      <Link href={`/${slug}`} prefetch={false} className="hidden shrink-0 sm:block lg:hidden" aria-label="مدیریت سفره‌مو بچین"><Logo className="size-8" /></Link>
      <div className="min-w-0 flex-1">
        <p className="hidden items-center gap-1 text-[11px] text-muted-foreground sm:flex">پنل مدیریت<ChevronLeft className="size-3" /><span className="font-medium text-foreground">{title}</span></p>
        <h1 className="truncate text-base leading-6 font-extrabold">{title}</h1>
      </div>
      <span className="hidden max-w-64 truncate text-xs text-muted-foreground xl:block">{sub}</span>
      <Button variant="outline" size="sm" className="hidden gap-2 text-muted-foreground md:inline-flex" onClick={() => setPalette(true)}>
        <Search className="size-4" />جست‌وجو<kbd className="rounded border bg-muted px-1 text-[10px]">Ctrl K</kbd>
      </Button>
      <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={() => setPalette(true)} aria-label="جست‌وجو"><Search /></Button>
      {onToggleTheme && (
        <Button variant="ghost" size="icon-sm" className="hidden sm:inline-flex" onClick={onToggleTheme} aria-label={theme === "dark" ? "حالت روشن" : "حالت تیره"} title={theme === "dark" ? "حالت روشن" : "حالت تیره"}>
          {theme === "dark" ? <Sun /> : <Moon />}
        </Button>
      )}
      <Button variant="ghost" size="icon-sm" className="hidden sm:inline-flex" render={<Link href="/" prefetch={false} target="_blank" />} aria-label="مشاهده‌ی سایت" title="مشاهده‌ی سایت"><ExternalLink /></Button>
      <Button variant="ghost" size="icon-sm" className="hidden sm:inline-flex" loading={refreshing} onClick={() => startRefresh(() => refresh())} aria-label="به‌روزرسانی" title="به‌روزرسانی">{!refreshing && <RefreshCw />}</Button>
      <Button variant="ghost" size="icon-sm" onClick={logout} aria-label="خروج" title="خروج"><LogOut /></Button>

      <Dialog open={palette} onOpenChange={setPalette}>
        <DialogContent className="top-[20%] max-w-md translate-y-0 p-0">
          <DialogTitle className="sr-only">رفتن به صفحه</DialogTitle>
          <div className="flex items-center gap-2 border-b px-3">
            <Search className="size-4 text-muted-foreground" />
            <Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="کجا می‌خوای بری؟" className="border-0 shadow-none focus-visible:ring-0" />
          </div>
          <div className="max-h-72 overflow-y-auto p-1.5">
            {items.map((it) => { const Icon = it.icon; return (
              <button key={it.key} onClick={() => { setPalette(false); setQuery(""); navigate(it.key) }}
                className={cn("flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition hover:bg-accent", (route === "contact" ? "contacts" : route) === it.key && "bg-accent font-bold")}>
                <Icon className="size-[18px]" />{it.label}
              </button> ) })}
            {items.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">صفحه‌ای پیدا نشد</p>}
          </div>
        </DialogContent>
      </Dialog>
    </header>
  )
}
