"use client"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTransition } from "react"
import { ExternalLink, LogOut, Moon, RefreshCw, Sun } from "lucide-react"
import { Logo } from "@/components/logo"
import { AdminNav } from "@/components/admin/nav"
import { useAdminApp } from "@/components/admin/app"
import { Button } from "@/components/ui/button"

// One bar: logo, the four sections, and icon actions. No sidebar,
// no breadcrumb, no command palette.
export function AdminHeader({ slug, theme, onToggleTheme, unread = 0, counts }: {
  slug: string
  theme?: "dark" | "light"
  onToggleTheme?: () => void
  unread?: number
  counts?: { sofrehs: number; items: number }
}) {
  const router = useRouter()
  const { refresh } = useAdminApp()
  const [refreshing, startRefresh] = useTransition()

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => null)
    router.refresh()
  }

  return (
    <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-[1200px] items-center gap-3 px-3 sm:px-6">
        <Link href={`/${slug}`} prefetch={false} className="flex shrink-0 items-center gap-2" aria-label="مدیریت سفره‌مو بچین">
          <Logo className="size-8" />
          <span className="leading-tight">
            <span className="block text-sm font-extrabold">سفره‌مو بچین</span>
            {counts && (
              <span className="hidden text-[11px] text-muted-foreground tabular-nums sm:block">
                {counts.sofrehs.toLocaleString("fa-IR")} سفره · {counts.items.toLocaleString("fa-IR")} چیدنی
              </span>
            )}
          </span>
        </Link>
        <div className="flex flex-1 justify-center">
          <AdminNav slug={slug} unread={unread} variant="top" />
        </div>
        <div className="flex shrink-0 items-center">
          {onToggleTheme && (
            <Button variant="ghost" size="icon-sm" onClick={onToggleTheme} aria-label={theme === "dark" ? "حالت روشن" : "حالت تیره"} title={theme === "dark" ? "حالت روشن" : "حالت تیره"}>
              {theme === "dark" ? <Sun /> : <Moon />}
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" render={<Link href="/" prefetch={false} target="_blank" />} aria-label="مشاهده‌ی سایت" title="مشاهده‌ی سایت"><ExternalLink /></Button>
          <Button variant="ghost" size="icon-sm" loading={refreshing} onClick={() => startRefresh(() => refresh())} aria-label="به‌روزرسانی" title="به‌روزرسانی">{!refreshing && <RefreshCw />}</Button>
          <Button variant="ghost" size="icon-sm" onClick={logout} aria-label="خروج" title="خروج"><LogOut /></Button>
        </div>
      </div>
    </header>
  )
}
