"use client"

import Link, { useLinkStatus } from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState, type ComponentType } from "react"
import { Activity, ChartColumn, Images, Layers, LayoutDashboard, Mail, Network, Settings } from "lucide-react"

import { fa } from "@/lib/format"
import { cn } from "@/lib/utils"

type NavItem = { href: string; label: string; icon: ComponentType<{ className?: string }>; badge?: number; badgeTone?: "gold" | "red" }

function useGroups(slug: string, unread: number): { title: string; items: NavItem[] }[] {
  return [
    {
      title: "نمای کلی",
      items: [
        { href: `/${slug}`, label: "خلاصه", icon: LayoutDashboard },
        { href: `/${slug}/activity`, label: "فعالیت", icon: Activity },
        { href: `/${slug}/traffic`, label: "بازدید", icon: ChartColumn },
      ],
    },
    {
      title: "محتوا",
      items: [
        { href: `/${slug}/sofrehs`, label: "سفره‌ها", icon: Layers },
        { href: `/${slug}/gallery`, label: "گالری", icon: Images },
        { href: `/${slug}/referrals`, label: "مرجع‌ها", icon: Network },
        { href: `/${slug}/contacts`, label: "پیام‌ها", icon: Mail, badge: unread, badgeTone: "gold" },
      ],
    },
    {
      title: "سیستم",
      items: [{ href: `/${slug}/settings`, label: "تنظیمات", icon: Settings }],
    },
  ]
}

function BadgePill({ n, tone }: { n: number; tone?: "gold" | "red" }) {
  return (
    <span
      className={cn(
        "ms-auto rounded-full px-1.5 py-0.5 text-[11px] leading-4 font-bold tabular-nums",
        tone === "red" ? "bg-primary text-primary-foreground" : "bg-primary text-primary-foreground",
      )}
    >
      {fa(n)}
    </span>
  )
}

function PendingDot() {
  const { pending } = useLinkStatus()
  if (!pending) return null
  return <span aria-hidden className="absolute top-1.5 end-1.5 size-1.5 animate-pulse rounded-full bg-current opacity-70" />
}

export function AdminNav({
  slug,
  unread,
  variant,
  collapsed = false,
}: {
  slug: string
  unread: number
  variant: "sidebar" | "bottom"
  collapsed?: boolean
}) {
  const pathname = usePathname()
  const groups = useGroups(slug, unread)
  const items = groups.flatMap((g) => g.items)
  // No prefetch: measured again 2026-12-14, a hover prefetch plus the
  // click render duplicates work (2-3 RSC per click) instead of reusing
  // the cache, recreating the aa77871 storm. One click, one render.
  // Instant active state: the clicked item lights up on the tap itself,
  // while the previous page stays on screen until the new one is ready
  // (no loading skeleton blanking the content on every navigation).
  const [pendingHref, setPendingHref] = useState<string | null>(null)
  useEffect(() => setPendingHref(null), [pathname])
  const intent = (href: string) => ({ onClick: () => setPendingHref(href) })

  if (variant === "bottom") {
    return (
      <nav
        aria-label="مدیریت"
        className="fixed inset-x-3 bottom-3 z-40 grid grid-cols-8 rounded-2xl border bg-popover/95 p-1.5 shadow-[0_12px_32px_rgb(0_0_0/0.45)] backdrop-blur lg:hidden"
        style={{ marginBottom: "env(safe-area-inset-bottom)" }}
      >
        {items.map((it) => {
          const active = pathname === it.href || pendingHref === it.href
          const Icon = it.icon
          return (
            <Link
              key={it.href}
              href={it.href}
              prefetch={false}
              {...intent(it.href)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex flex-col items-center gap-0.5 rounded-xl px-0.5 py-1.5 text-[10px] transition-all duration-150 active:scale-95",
                active ? "bg-gold/15 font-bold text-gold" : "text-muted-foreground active:bg-muted/60",
              )}
            >
              <span className="relative">
                <Icon className="size-5" />
                {it.badge !== undefined && it.badge > 0 && (
                  <span
                    className={cn(
                      "absolute -top-1.5 -end-2.5 grid min-w-4 place-items-center rounded-full px-0.5 text-[9px] leading-4 font-bold tabular-nums",
                      it.badgeTone === "red" ? "bg-primary text-primary-foreground" : "bg-primary text-primary-foreground",
                    )}
                  >
                    {fa(it.badge)}
                  </span>
                )}
              </span>
              {it.label}
              <PendingDot />
            </Link>
          )
        })}
      </nav>
    )
  }

  return (
    <nav aria-label="مدیریت" className="space-y-5">
      {groups.map((group) => (
        <div key={group.title} className="space-y-1">
          {!collapsed && <p className="px-3 pb-1.5 text-[11px] font-medium text-muted-foreground/60">{group.title}</p>}
          {group.items.map((it) => {
            const active = pathname === it.href || pendingHref === it.href
            const Icon = it.icon
            return (
              <Link
                key={it.href}
                href={it.href}
                prefetch={false}
                {...intent(it.href)}
                title={collapsed ? it.label : undefined}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-all duration-150 active:scale-[0.98]",
                  collapsed && "justify-center px-2",
                  active ? "bg-primary font-bold text-primary-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <Icon className="size-[18px] shrink-0" />
                {!collapsed && it.label}
                {!collapsed && it.badge !== undefined && it.badge > 0 && <BadgePill n={it.badge} tone={it.badgeTone} />}
                {collapsed && it.badge !== undefined && it.badge > 0 && (
                  <span className="absolute top-1 end-1 size-2 rounded-full bg-gold" />
                )}
                <PendingDot />
              </Link>
            )
          })}
        </div>
      ))}
    </nav>
  )
}
