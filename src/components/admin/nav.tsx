"use client"
import Link from "next/link"
import type { ComponentType } from "react"
import { useAdminApp, type AdminPageKey } from "@/components/admin/app"
import { HandCoins, BadgeCheck, Activity, Gift, Images, Layers, LayoutDashboard, Gem, Mail, Users, Network, Settings, Shapes } from "lucide-react"
import { fa } from "@/lib/format"
import { cn } from "@/lib/utils"
import { SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar"

export type NavItem = { key: AdminPageKey; href: string; label: string; icon: ComponentType<{ className?: string }>; badge?: number }
export function useGroups(slug: string, unread: number): { title: string; items: NavItem[] }[] {
  return [
    { title: "اصلی", items: [
      { key: "summary", href: `/${slug}`, label: "خلاصه", icon: LayoutDashboard },
      { key: "activity", href: `/${slug}/activity`, label: "فعالیت", icon: Activity },
      { key: "sofrehs", href: `/${slug}/sofrehs`, label: "سفره‌ها", icon: Layers },
      { key: "users", href: `/${slug}/users`, label: "کاربرها", icon: Users },
      { key: "gallery", href: `/${slug}/gallery`, label: "گالری", icon: Images } ] },
    { title: "مدیریت", items: [
      { key: "referrals", href: `/${slug}/referrals`, label: "مرجع‌ها", icon: Network },
      { key: "items", href: `/${slug}/items`, label: "چیدنی‌ها", icon: Shapes },
      { key: "paid", href: `/${slug}/paid`, label: "پولی‌ها", icon: Gem },
      { key: "gifts", href: `/${slug}/gifts`, label: "هدیه‌ها", icon: Gift },
      { key: "claims", href: `/${slug}/claims`, label: "تأیید پرداخت", icon: BadgeCheck },
      { key: "donations", href: `/${slug}/donations`, label: "دونیت‌ها", icon: HandCoins },
      { key: "contacts", href: `/${slug}/contacts`, label: "پیام‌ها", icon: Mail, badge: unread },
      { key: "settings", href: `/${slug}/settings`, label: "تنظیمات", icon: Settings } ] },
  ]
}

export function AdminNav({ slug, unread, variant }: { slug: string; unread: number; variant: "sidebar" | "bottom" }) {
  const { route, pending, prefetch } = useAdminApp()
  const groups = useGroups(slug, unread)
  const items = groups.flatMap((g) => g.items)
  const intent = (key: AdminPageKey) => ({ onMouseEnter: () => prefetch(key), onFocus: () => prefetch(key), onTouchStart: () => prefetch(key) })

  if (variant === "bottom") {
    return (
      <nav aria-label="مدیریت" className="fixed inset-x-3 bottom-3 z-40 grid grid-cols-13 rounded-2xl border bg-popover p-1.5 shadow-lg lg:hidden" style={{ marginBottom: "env(safe-area-inset-bottom)" }}>
        {items.map((it) => {
          const active = ((pending ?? route) === "contact" ? "contacts" : (pending ?? route)) === it.key; const Icon = it.icon
          return (
            <Link key={it.href} href={it.href} prefetch={false} {...intent(it.key)} aria-current={active ? "page" : undefined}
              className={cn("relative flex flex-col items-center gap-0.5 rounded-xl px-0.5 py-1.5 text-[10px] transition active:scale-95", active ? "bg-accent font-bold text-accent-foreground" : "text-muted-foreground")}>
              <span className="relative"><Icon className="size-5" />
                {!!it.badge && <span className="absolute -top-1.5 -end-2.5 grid min-w-4 place-items-center rounded-full bg-primary px-0.5 text-[9px] leading-4 font-bold text-primary-foreground tabular-nums">{fa(it.badge)}</span>}
              </span>{it.label}
            </Link> )
        })}
      </nav> )
  }

  return (<>
    {groups.map((group) => (
      <SidebarGroup key={group.title}>
        <SidebarGroupLabel>{group.title}</SidebarGroupLabel>
        <SidebarGroupContent><SidebarMenu>
          {group.items.map((it) => {
            const active = ((pending ?? route) === "contact" ? "contacts" : (pending ?? route)) === it.key; const Icon = it.icon
            return (
              <SidebarMenuItem key={it.href}>
                <SidebarMenuButton isActive={active} tooltip={it.label} render={<Link href={it.href} prefetch={false} {...intent(it.key)} aria-current={active ? "page" : undefined} />}>
                  <Icon /><span>{it.label}</span>
                  {pending === it.key && <span aria-hidden className="ms-auto size-1.5 animate-pulse rounded-full bg-current opacity-70" />}
                </SidebarMenuButton>
                {!!it.badge && <SidebarMenuBadge>{fa(it.badge)}</SidebarMenuBadge>}
              </SidebarMenuItem> )
          })}
        </SidebarMenu></SidebarGroupContent>
      </SidebarGroup> ))}
  </>)
}
