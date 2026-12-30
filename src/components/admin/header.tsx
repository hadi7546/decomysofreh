"use client"

import { useTransition } from "react"
import { CalendarDays, Mail, Moon, RefreshCw, Search, Sun } from "lucide-react"
import { useAdminApp } from "./app"
import { allowed } from "./roles"
import { pageTitle } from "./pages"
import { fa } from "@/lib/format"

const dateFormat = new Intl.DateTimeFormat("fa-IR", { dateStyle: "full", timeZone: "Asia/Tehran" })
const iconButton = "relative grid size-10 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"

export function AdminHeader({ theme, toggle, search }: { theme: string; toggle: () => void; search: () => void }) {
  const { route, refresh, slug, counts, role } = useAdminApp()
  const [refreshing, startRefresh] = useTransition()
  const themeLabel = theme === "dark" ? "حالت روشن" : "حالت تیره"
  return (
    <header className="sticky top-0 z-20 border-b bg-card">
      <div className="mx-auto flex h-16 max-w-[1500px] items-center gap-1 px-3 sm:h-20 sm:px-6 xl:px-8">
        <div className="me-auto">
          <h1 className="text-lg font-extrabold sm:text-xl">{pageTitle(route)}</h1>
          <p suppressHydrationWarning className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground sm:text-xs">
            <CalendarDays className="hidden size-3.5 sm:block" />{dateFormat.format(Date.now())}
          </p>
        </div>
        <button onClick={search} aria-label="جست‌وجو در پنل" className="flex h-10 w-10 items-center justify-center gap-2 rounded-xl text-sm text-muted-foreground hover:bg-muted sm:me-3 sm:w-56 sm:justify-start sm:border sm:bg-background sm:px-3">
          <Search className="size-[18px]" />
          <span className="hidden sm:block">جست‌وجو در پنل…</span>
          <kbd dir="ltr" className="ms-auto hidden rounded-md border bg-card px-1.5 py-0.5 text-[11px] sm:block">Ctrl K</kbd>
        </button>
        <button className={iconButton} onClick={() => startRefresh(refresh)} disabled={refreshing} aria-label="به‌روزرسانی" title="به‌روزرسانی">
          <RefreshCw className={refreshing ? "size-[18px] animate-spin" : "size-[18px]"} />
        </button>
        <button className={iconButton} onClick={toggle} aria-label={themeLabel} title={themeLabel}>
          {theme === "dark" ? <Sun className="size-5" /> : <Moon className="size-5" />}
        </button>
        {allowed(role, "contacts") && <a className={iconButton + " hidden sm:grid"} href={`/${slug}/contacts`} title="پیام‌ها" aria-label="پیام‌ها">
          <Mail className="size-5" />
          {counts.unread > 0 && <span className="absolute -end-1 top-0 min-w-4 rounded-full bg-rose-600 px-1 text-[10px] leading-4 font-bold text-white">{fa(counts.unread)}</span>}
        </a>}
      </div>
    </header>
  )
}
