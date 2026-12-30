"use client"

import { useEffect, useState, type ReactNode } from "react"
import { AdminHeader } from "./header"
import { MobileNav, PagePicker, Sidebar } from "./nav"
import { AdminAppProvider, type AdminCounts } from "./app"

export type AdminTheme = "dark" | "light"

export function AdminShell({ slug, counts, role, username, initialTheme = "dark", children }: {
  slug: string
  counts: AdminCounts
  role?: string
  username?: string
  initialTheme?: AdminTheme
  children: ReactNode
}) {
  const [theme, setTheme] = useState(initialTheme)
  const [picker, setPicker] = useState<"search" | "menu" | null>(null)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyK") {
        e.preventDefault()
        setPicker(value => value ? null : "search")
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  function toggle() {
    const next = theme === "dark" ? "light" : "dark"
    setTheme(next)
    document.cookie = `admin-theme=${next}; path=/; max-age=31536000; samesite=lax`
    const bg = next === "light" ? "#faf6ef" : "#0d0a08"
    document.documentElement.style.backgroundColor = bg
    document.documentElement.style.colorScheme = next
    document.body.style.backgroundColor = bg
    try { localStorage.setItem("admin-theme", next) } catch {}
  }
  return (
    <AdminAppProvider slug={slug} initialCounts={counts} role={role} username={username}>
      <div className={`admin-${theme} flex min-h-dvh bg-background text-foreground`}>
        <Sidebar />
        <div className="min-w-0 flex-1">
          <AdminHeader theme={theme} toggle={toggle} search={() => setPicker("search")} />
          <main className="mx-auto w-full max-w-[1500px] px-3 pt-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-6 lg:pb-10 xl:px-8">
            {children}
          </main>
        </div>
        <MobileNav open={() => setPicker("menu")} />
        {picker && <PagePicker close={() => setPicker(null)} focusSearch={picker === "search"} />}
      </div>
    </AdminAppProvider>
  )
}
