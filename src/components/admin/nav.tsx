"use client"
import Link from "next/link"
import type { ComponentType } from "react"
import { useAdminApp, type AdminPageKey } from "@/components/admin/app"
import {
  Activity, BarChart3, Gem, Gift, HandCoins, Home, Images, Layers,
  Mail, Network, Settings, Shapes, Users,
} from "lucide-react"
import { fa } from "@/lib/format"
import { cn } from "@/lib/utils"

// Four places, that's the whole panel:
//   خانه      خلاصه · فعالیت · بازدید
//   پیام‌ها   تیکت‌ها
//   سفره‌ها   سفره‌ها · کاربرها · گالری
//   تنظیمات   تنظیمات · چیدنی‌ها · پولی‌ها · هدیه‌ها · دونیت‌ها · مرجع‌ها
// Every old page keeps its URL and function; it just lives as a pill
// inside its section instead of a top-level sidebar entry.
export type NavItem = {
  key: AdminPageKey
  href: string
  label: string
  icon: ComponentType<{ className?: string }>
  badge?: number
}
export type NavGroup = { key: AdminPageKey; label: string; icon: NavItem["icon"]; items: NavItem[] }

export function useGroups(slug: string, unread: number): NavGroup[] {
  const item = (key: AdminPageKey, seg: string, label: string, icon: NavItem["icon"], badge?: number): NavItem => ({
    key, href: seg ? `/${slug}/${seg}` : `/${slug}`, label, icon, badge,
  })
  return [
    { key: "summary", label: "خانه", icon: Home, items: [
      item("summary", "", "خلاصه", Home),
      item("activity", "activity", "فعالیت", Activity),
      item("traffic", "traffic", "بازدید", BarChart3),
    ] },
    { key: "contacts", label: "پیام‌ها", icon: Mail, items: [
      item("contacts", "contacts", "پیام‌ها", Mail, unread),
    ] },
    { key: "sofrehs", label: "سفره‌ها", icon: Layers, items: [
      item("sofrehs", "sofrehs", "سفره‌ها", Layers),
      item("users", "users", "کاربرها", Users),
      item("gallery", "gallery", "گالری", Images),
    ] },
    { key: "settings", label: "تنظیمات", icon: Settings, items: [
      item("settings", "settings", "تنظیمات", Settings),
      item("items", "items", "چیدنی‌ها", Shapes),
      item("paid", "paid", "پولی‌ها", Gem),
      item("gifts", "gifts", "هدیه‌ها", Gift),
      item("donations", "donations", "دونیت‌ها", HandCoins),
      item("referrals", "referrals", "مرجع‌ها", Network),
    ] },
  ]
}

function activeGroup(groups: NavGroup[], route: AdminPageKey): NavGroup {
  const key = route === "contact" ? "contacts" : route
  return groups.find((g) => g.items.some((i) => i.key === key)) ?? groups[0]
}

export function AdminNav({ slug, unread, variant }: { slug: string; unread: number; variant: "top" | "bottom" | "sub" }) {
  const { route, prefetch } = useAdminApp()
  const groups = useGroups(slug, unread)
  const current = activeGroup(groups, route)
  const routeKey = route === "contact" ? "contacts" : route
  // Touching a section warms its pages, so the pills inside it are
  // already loaded when tapped. Data endpoints are SWR-cached.
  const warm = (g: NavGroup) => () => g.items.forEach((i) => prefetch(i.key))

  if (variant === "sub") {
    if (current.items.length < 2) return null
    return (
      <nav aria-label={current.label} className="-mx-3 mb-4 flex gap-1.5 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {current.items.map((it) => {
          const active = routeKey === it.key
          const Icon = it.icon
          return (
            <Link key={it.key} href={it.href} prefetch={false}
              onMouseEnter={() => prefetch(it.key)} onTouchStart={() => prefetch(it.key)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-[13px] transition active:scale-95",
                active ? "border-transparent bg-primary font-bold text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground",
              )}>
              <Icon className="size-4" />{it.label}
            </Link>
          )
        })}
      </nav>
    )
  }

  if (variant === "bottom") {
    return (
      <nav aria-label="مدیریت" className="fixed inset-x-3 bottom-3 z-40 grid grid-cols-4 rounded-2xl border bg-popover p-1.5 shadow-lg lg:hidden" style={{ marginBottom: "env(safe-area-inset-bottom)" }}>
        {groups.map((g) => {
          const active = current.key === g.key
          const Icon = g.icon
          const badge = g.items.reduce((n, i) => n + (i.badge ?? 0), 0)
          return (
            <Link key={g.key} href={g.items[0].href} prefetch={false}
              onTouchStart={warm(g)} onMouseEnter={warm(g)}
              aria-current={active ? "page" : undefined}
              className={cn("relative flex flex-col items-center gap-0.5 rounded-xl py-2 text-xs transition active:scale-95",
                active ? "bg-accent font-bold text-accent-foreground" : "text-muted-foreground")}>
              <span className="relative"><Icon className="size-5" />
                {!!badge && <span className="absolute -top-1.5 -end-2.5 grid min-w-4 place-items-center rounded-full bg-primary px-0.5 text-[9px] leading-4 font-bold text-primary-foreground tabular-nums">{fa(badge)}</span>}
              </span>{g.label}
            </Link>
          )
        })}
      </nav>
    )
  }

  return (
    <nav aria-label="مدیریت" className="hidden items-center gap-1 lg:flex">
      {groups.map((g) => {
        const active = current.key === g.key
        const Icon = g.icon
        const badge = g.items.reduce((n, i) => n + (i.badge ?? 0), 0)
        return (
          <Link key={g.key} href={g.items[0].href} prefetch={false}
            onMouseEnter={warm(g)} onFocus={warm(g)}
            aria-current={active ? "page" : undefined}
            className={cn("flex items-center gap-2 rounded-full px-4 py-2 text-sm transition",
              active ? "bg-primary font-bold text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground")}>
            <Icon className="size-4" />{g.label}
            {!!badge && <span className={cn("grid min-w-5 place-items-center rounded-full px-1 text-[11px] leading-5 font-bold tabular-nums",
              active ? "bg-primary-foreground/20" : "bg-primary text-primary-foreground")}>{fa(badge)}</span>}
          </Link>
        )
      })}
    </nav>
  )
}
