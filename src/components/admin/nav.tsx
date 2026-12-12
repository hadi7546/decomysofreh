"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState, type ComponentType } from "react"
import { Activity, ChartColumn, Flag, Layers, LayoutDashboard, Mail, Network, Settings } from "lucide-react"

import { fa } from "@/lib/format"
import { cn } from "@/lib/utils"

type NavItem = { href: string; label: string; icon: ComponentType<{ className?: string }>; badge?: number; badgeTone?: "gold" | "red" }

function useItems(slug: string, reported: number, unread: number): NavItem[] {
  return [
    { href: `/${slug}`, label: "خلاصه", icon: LayoutDashboard },
    { href: `/${slug}/sofrehs`, label: "سفره‌ها", icon: Layers },
    { href: `/${slug}/activity`, label: "فعالیت", icon: Activity },
    { href: `/${slug}/traffic`, label: "بازدید", icon: ChartColumn },
    { href: `/${slug}/referrals`, label: "مرجع‌ها", icon: Network },
    { href: `/${slug}/reported`, label: "گزارش‌ها", icon: Flag, badge: reported, badgeTone: "red" },
    { href: `/${slug}/contacts`, label: "پیام‌ها", icon: Mail, badge: unread, badgeTone: "gold" },
    { href: `/${slug}/settings`, label: "تنظیمات", icon: Settings },
  ]
}

function BadgePill({ n, tone }: { n: number; tone?: "gold" | "red" }) {
  return (
    <span
      className={cn(
        "ms-auto rounded-full px-1.5 py-0.5 text-[11px] leading-4 font-bold tabular-nums",
        tone === "red" ? "bg-primary text-primary-foreground" : "bg-gold text-black",
      )}
    >
      {fa(n)}
    </span>
  )
}

export function AdminNav({
  slug,
  reported,
  unread,
  variant,
}: {
  slug: string
  reported: number
  unread: number
  variant: "sidebar" | "bottom"
}) {
  const pathname = usePathname()
  const items = useItems(slug, reported, unread)
  // Only the visible variant prefetches, decided from the real viewport in
  // an effect: both navs are mounted (one CSS-hidden), and the SSR snapshot
  // would otherwise prefetch every admin page twice on phones.
  const [prefetch, setPrefetch] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)")
    const update = () => setPrefetch(variant === "sidebar" ? mq.matches : !mq.matches)
    update()
    mq.addEventListener("change", update)
    return () => mq.removeEventListener("change", update)
  }, [variant])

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
              prefetch={prefetch}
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
                      it.badgeTone === "red" ? "bg-primary text-primary-foreground" : "bg-gold text-black",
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
    <nav aria-label="مدیریت" className="space-y-1">
      <p className="px-3 pt-1 pb-2 text-[11px] font-medium tracking-wide text-muted-foreground/70">مدیریت</p>
      {items.map((it) => {
        const active = pathname === it.href
        const Icon = it.icon
        return (
          <Link
            key={it.href}
            href={it.href}
            prefetch={prefetch}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-all duration-150 active:scale-[0.98]",
              active
                ? "bg-gold/12 font-bold text-gold before:absolute before:inset-y-2 before:start-0 before:w-0.5 before:rounded-full before:bg-gold"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            <Icon className="size-[18px] shrink-0" />
            {it.label}
            {it.badge !== undefined && it.badge > 0 && <BadgePill n={it.badge} tone={it.badgeTone} />}
          </Link>
        )
      })}
    </nav>
  )
}
