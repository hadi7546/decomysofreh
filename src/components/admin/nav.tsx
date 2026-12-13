"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import type { ComponentType } from "react"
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
  const router = useRouter()
  const groups = useGroups(slug, unread)
  const items = groups.flatMap((g) => g.items)
  // No viewport prefetch: every admin page is a dynamic SSR render, and
  // prefetching all eight on dashboard load stole CPU from the page the
  // admin was actually looking at (twice, both nav variants mount).
  // Prefetch on hover/touch intent instead; the backend caches make the
  // render itself cheap and the skeleton covers the click.
  const intent = (href: string) => ({
    onMouseEnter: () => router.prefetch(href),
    onTouchStart: () => router.prefetch(href),
    onFocus: () => router.prefetch(href),
  })

  if (variant === "bottom") {
    return (
      <nav
        aria-label="مدیریت"
        className="fixed inset-x-3 bottom-3 z-40 grid grid-cols-8 rounded-2xl border bg-popover/95 p-1.5 shadow-[0_12px_32px_rgb(0_0_0/0.45)] backdrop-blur lg:hidden"
        style={{ marginBottom: "env(safe-area-inset-bottom)" }}
      >
        {items.map((it) => {
          const active = pathname === it.href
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
            const active = pathname === it.href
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
              </Link>
            )
          })}
        </div>
      ))}
    </nav>
  )
}
