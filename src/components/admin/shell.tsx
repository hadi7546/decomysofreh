"use client"
import { useState, type ReactNode } from "react"
import { AdminHeader } from "@/components/admin/header"
import { AdminNav } from "@/components/admin/nav"
import { AdminAppProvider, useAdminApp } from "@/components/admin/app"
import { cn } from "@/lib/utils"

// Simple shell: top bar with four sections, pills for the pages
// inside the current section, bottom bar with the same four on
// mobile. No sidebar.
export type AdminTheme = "dark" | "light"

function AdminShellInner({ slug, counts, initialTheme = "dark", children }: {
  slug: string
  counts: { sofrehs: number; items: number; unread: number }
  initialTheme?: AdminTheme
  children: ReactNode
}) {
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
    <div className={cn(theme === "dark" ? "admin-dark" : "admin-light", "min-h-dvh bg-background text-foreground")}>
      <AdminHeader slug={slug} theme={theme} onToggleTheme={toggleTheme} unread={counts.unread} counts={counts} />
      <main className="mx-auto w-full min-w-0 max-w-[1200px] px-3 pt-4 pb-24 sm:px-6 lg:py-6">
        <AdminNav slug={slug} unread={counts.unread} variant="sub" />
        {children}
      </main>
      <AdminNav slug={slug} unread={counts.unread} variant="bottom" />
    </div>
  )
}

export function AdminShell(props: { slug: string; counts: { sofrehs: number; items: number; unread: number }; initialTheme?: AdminTheme; children: ReactNode }) {
  return (<AdminAppProvider slug={props.slug} initialCounts={props.counts}><AdminShellInner {...props} /></AdminAppProvider>)
}
