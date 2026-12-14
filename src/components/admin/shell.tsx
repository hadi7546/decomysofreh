"use client"
import Link from "next/link"
import { useState, type ReactNode } from "react"
import { Mail } from "lucide-react"
import { Logo } from "@/components/logo"
import { AdminHeader } from "@/components/admin/header"
import { AdminNav } from "@/components/admin/nav"
import { AdminAppProvider, useAdminApp } from "@/components/admin/app"
import { fa } from "@/lib/format"
import { cn } from "@/lib/utils"
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"

// Shell adapted from Kiranism/next-shadcn-dashboard-starter (MIT):
// shadcn Sidebar (inset, icon-collapsible, mobile sheet) customized
// for Persian RTL; data/auth/routing stay the existing Go-backed app.
export type AdminTheme = "dark" | "light"

function AdminShellInner({ slug, counts, initialTheme = "dark", children }: { slug: string; counts: { sofrehs: number; items: number; unread: number }; initialTheme?: AdminTheme; children: ReactNode }) {
  const [theme, setTheme] = useState<AdminTheme>(initialTheme)
  const toggleTheme = () => setTheme((t) => {
    const next = t === "dark" ? "light" : "dark"
    try {
      localStorage.setItem("admin-theme", next)
      document.cookie = `admin-theme=${next}; path=/; max-age=31536000; samesite=lax`
      const bg = next === "light" ? "oklch(0.97 0 0)" : "oklch(0.145 0 0)"
      document.documentElement.style.backgroundColor = bg
      document.documentElement.style.colorScheme = next
      document.body.style.backgroundColor = bg
    } catch {}
    return next
  })
  const { counts: liveCounts } = useAdminApp()
  counts = liveCounts

  return (
    <div className={cn(theme === "dark" ? "admin-dark" : "admin-light", "min-h-dvh bg-sidebar text-foreground")}>
      <TooltipProvider>
      <SidebarProvider>
        <Sidebar side="right" variant="inset" collapsible="icon">
          <SidebarHeader>
            <SidebarMenu><SidebarMenuItem>
              <SidebarMenuButton size="lg" tooltip="سفره‌مو بچین" render={<Link href={`/${slug}`} prefetch={false} />}>
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground"><Logo className="size-5" /></span>
                <span className="min-w-0 text-start">
                  <span className="block truncate text-sm leading-5 font-extrabold">سفره‌مو بچین</span>
                  <span className="block text-[11px] text-muted-foreground">پنل مدیریت</span>
                </span>
              </SidebarMenuButton>
            </SidebarMenuItem></SidebarMenu>
          </SidebarHeader>
          <SidebarContent>
            <AdminNav slug={slug} unread={counts.unread} variant="sidebar" />
          </SidebarContent>
          <SidebarFooter>
            {counts.unread > 0 && (
              <SidebarMenu><SidebarMenuItem>
                <SidebarMenuButton tooltip={`${fa(counts.unread)} پیام نخونده`} render={<Link href={`/${slug}/contacts`} prefetch={false} />}>
                  <Mail /><span>{fa(counts.unread)} پیام نخونده</span>
                </SidebarMenuButton>
              </SidebarMenuItem></SidebarMenu>
            )}
            <p className="px-2 text-center text-[11px] text-muted-foreground/70 tabular-nums group-data-[collapsible=icon]:hidden">
              {fa(counts.sofrehs)} سفره · {fa(counts.items)} چیدنی
            </p>
          </SidebarFooter>
          <SidebarRail />
        </Sidebar>
        <SidebarInset className="min-w-0 overflow-x-clip">
          <AdminHeader slug={slug} theme={theme} onToggleTheme={toggleTheme} unread={counts.unread} />
          <main className="mx-auto w-full min-w-0 max-w-[1400px] px-3 py-5 pb-28 sm:px-6 lg:px-7 lg:py-6 lg:pb-10">{children}</main>
        </SidebarInset>
      </SidebarProvider>
      </TooltipProvider>
      <AdminNav slug={slug} unread={counts.unread} variant="bottom" />
    </div>
  )
}

export function AdminShell(props: { slug: string; counts: { sofrehs: number; items: number; unread: number }; initialTheme?: AdminTheme; children: ReactNode }) {
  return (<AdminAppProvider slug={props.slug} initialCounts={props.counts}><AdminShellInner {...props} /></AdminAppProvider>)
}
