"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { fa } from "@/components/sofreh"
import { cn } from "@/lib/utils"

type NavItem = { href: string; label: string; badge?: number }

export function AdminNav({ slug, reported, unread, variant }: { slug: string; reported: number; unread: number; variant: "sidebar" | "top" }) {
  const pathname = usePathname()
  const items: NavItem[] = [
    { href: `/${slug}`, label: "خلاصه" },
    { href: `/${slug}/sofrehs`, label: "سفره‌ها" },
    { href: `/${slug}/activity`, label: "فعالیت" },
    { href: `/${slug}/stats`, label: "آمار" },
    { href: `/${slug}/reported`, label: "گزارش‌ها", badge: reported },
    { href: `/${slug}/contacts`, label: "پیام‌ها", badge: unread },
    { href: `/${slug}/settings`, label: "تنظیمات" },
  ]
  return (
    <nav className={variant === "top" ? "flex gap-1 overflow-x-auto whitespace-nowrap" : "space-y-1"}>
      {items.map((it) => {
        const active = pathname === it.href
        return (
          <Link
            key={it.href}
            href={it.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition",
              variant === "top" && "shrink-0",
              active ? "bg-gold/15 font-bold text-gold" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            {it.label}
            {it.badge !== undefined && it.badge > 0 && (
              <span className="rounded-full bg-gold px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-black">{fa(it.badge)}</span>
            )}
          </Link>
        )
      })}
    </nav>
  )
}
