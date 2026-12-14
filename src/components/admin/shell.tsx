"use client"

import Link from "next/link"
import { useEffect, useState, type ReactNode } from "react"
import { Mail } from "lucide-react"

import { Logo } from "@/components/logo"
import { AdminHeader } from "@/components/admin/header"
import { AdminNav } from "@/components/admin/nav"
import { AdminAppProvider, useAdminApp } from "@/components/admin/app"
import { fa } from "@/lib/format"
import { cn } from "@/lib/utils"

// Inset shell, after the Studio Admin template: the sidebar sits on the
// page background and the content lives in one rounded panel. The sidebar
// collapses to icons on desktop and the choice is remembered.
export type AdminTheme = "dark" | "light"

function AdminShellInner({
  slug,
  counts,
  initialTheme = "dark",
  children,
}: {
  slug: string
  counts: { sofrehs: number; items: number; unread: number }
  initialTheme?: AdminTheme
  children: ReactNode
}) {
  const [theme, setTheme] = useState<AdminTheme>(initialTheme)
  const toggleTheme = () =>
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark"
      try {
        localStorage.setItem("admin-theme", next)
        document.cookie = `admin-theme=${next}; path=/; max-age=31536000; samesite=lax`
        // Keep the document canvas in step so overscroll and the next
        // refresh never show the other theme behind the panel.
        const bg = next === "light" ? "oklch(0.97 0 0)" : "oklch(0.145 0 0)"
        document.documentElement.style.backgroundColor = bg
        document.documentElement.style.colorScheme = next
        document.body.style.backgroundColor = bg
      } catch {}
      return next
    })
  const { counts: liveCounts } = useAdminApp()
  counts = liveCounts
  const [collapsed, setCollapsed] = useState(false)
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("admin-sidebar") === "icons")
    } catch {}
  }, [])
  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem("admin-sidebar", c ? "full" : "icons")
      } catch {}
      return !c
    })

  return (
    <div className={cn(theme === "dark" ? "admin-dark" : "admin-light", "min-h-dvh overflow-x-clip bg-(--admin-shell) text-foreground lg:grid", collapsed ? "lg:grid-cols-[4.5rem_minmax(0,1fr)]" : "lg:grid-cols-[15.5rem_minmax(0,1fr)]")}>
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col lg:flex">
        <Link
          href={`/${slug}`}
          prefetch={false}
          className={cn("flex items-center gap-2.5 px-4 pt-5 pb-4", collapsed && "justify-center px-2")}
          title="سفره‌مو بچین"
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
            <Logo className="size-6" />
          </span>
          {!collapsed && (
            <span className="min-w-0">
              <span className="block truncate text-sm leading-5 font-extrabold">سفره‌مو بچین</span>
              <span className="block text-[11px] text-muted-foreground">پنل مدیریت</span>
            </span>
          )}
        </Link>
        <div className="flex-1 overflow-y-auto px-3 pb-4">
          <AdminNav slug={slug} unread={counts.unread} variant="sidebar" collapsed={collapsed} />
        </div>
        <div className="p-3">
          {counts.unread > 0 ? (
            <Link
              href={`/${slug}/contacts`}
              prefetch={false}
              title={fa(counts.unread) + " پیام نخونده"}
              className={cn(
                "flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5 text-xs font-medium text-primary transition hover:bg-primary/10",
                collapsed && "justify-center px-2",
              )}
            >
              <Mail className="size-4 shrink-0" />
              {!collapsed && <span>{fa(counts.unread)} پیام نخونده</span>}
            </Link>
          ) : (
            !collapsed && <p className="rounded-lg bg-muted/40 px-3 py-2.5 text-center text-xs text-muted-foreground">همه‌چیز آرومه</p>
          )}
          {!collapsed && (
            <p className="mt-3 px-1 text-center text-[11px] text-muted-foreground/70 tabular-nums">
              {fa(counts.sofrehs)} سفره · {fa(counts.items)} چیدنی
            </p>
          )}
        </div>
      </aside>

      {/* Content panel */}
      <div className="min-w-0 lg:py-3 lg:pe-3">
        <div className="min-h-dvh bg-background lg:min-h-[calc(100dvh-1.5rem)] lg:rounded-2xl lg:border lg:shadow-[0_8px_40px_rgb(0_0_0/0.35)]">
          <AdminHeader slug={slug} onToggleSidebar={toggle} collapsed={collapsed} theme={theme} onToggleTheme={toggleTheme} />
          <main className="mx-auto w-full min-w-0 max-w-[1400px] px-3 py-5 pb-28 sm:px-6 lg:px-7 lg:py-6 lg:pb-10">
{children}
          </main>
        </div>
      </div>

      {/* Mobile bottom nav */}
      <AdminNav slug={slug} unread={counts.unread} variant="bottom" />
    </div>
  )
}

export function AdminShell(props: {
  slug: string
  counts: { sofrehs: number; items: number; unread: number }
  initialTheme?: AdminTheme
  children: ReactNode
}) {
  return (
    <AdminAppProvider slug={props.slug} initialCounts={props.counts}>
      <AdminShellInner {...props} />
    </AdminAppProvider>
  )
}
