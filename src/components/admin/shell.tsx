"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useState, useTransition, type CSSProperties, type FormEvent, type ReactNode } from "react"
import {
  ActivityIcon,
  CommandIcon,
  DatabaseIcon,
  ExternalLinkIcon,
  FlagIcon,
  InboxIcon,
  LayoutDashboardIcon,
  LogOutIcon,
  MailIcon,
  PanelLeftIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  SettingsIcon,
  type LucideIcon,
} from "lucide-react"

import { fa } from "@/components/sofreh"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { cn } from "@/lib/utils"

// The stock shadcn neutral dark palette, scoped to the admin shell so the
// public site keeps its warm Yalda theme.
const NEUTRAL_DARK = {
  "--background": "oklch(0.145 0 0)",
  "--foreground": "oklch(0.985 0 0)",
  "--card": "oklch(0.205 0 0)",
  "--card-foreground": "oklch(0.985 0 0)",
  "--popover": "oklch(0.205 0 0)",
  "--popover-foreground": "oklch(0.985 0 0)",
  "--primary": "oklch(0.922 0 0)",
  "--primary-foreground": "oklch(0.205 0 0)",
  "--secondary": "oklch(0.269 0 0)",
  "--secondary-foreground": "oklch(0.985 0 0)",
  "--muted": "oklch(0.269 0 0)",
  "--muted-foreground": "oklch(0.708 0 0)",
  "--accent": "oklch(0.269 0 0)",
  "--accent-foreground": "oklch(0.985 0 0)",
  "--destructive": "oklch(0.704 0.191 22.216)",
  "--border": "oklch(1 0 0 / 10%)",
  "--input": "oklch(1 0 0 / 15%)",
  "--ring": "oklch(0.556 0 0)",
  "--chart-1": "oklch(0.488 0.243 264.376)",
  "--chart-2": "oklch(0.696 0.17 162.48)",
  "--chart-3": "oklch(0.769 0.188 70.08)",
  "--chart-4": "oklch(0.627 0.265 303.9)",
  "--chart-5": "oklch(0.645 0.246 16.439)",
  "--sidebar": "oklch(0.205 0 0)",
  "--sidebar-foreground": "oklch(0.985 0 0)",
  "--sidebar-primary": "oklch(0.488 0.243 264.376)",
  "--sidebar-primary-foreground": "oklch(0.985 0 0)",
  "--sidebar-accent": "oklch(0.269 0 0)",
  "--sidebar-accent-foreground": "oklch(0.985 0 0)",
  "--sidebar-border": "oklch(1 0 0 / 10%)",
  "--sidebar-ring": "oklch(0.556 0 0)",
  "--gold": "oklch(0.769 0.188 70.08)",
} as CSSProperties

type NavItem = { href: string; label: string; icon: LucideIcon; badge?: number }

function SidebarMenuButton({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: NavItem
  active: boolean
  collapsed: boolean
  onNavigate?: () => void
}) {
  const Icon = item.icon
  return (
    <li data-slot="sidebar-menu-item" className="group/menu-item relative">
      <Link
        href={item.href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        title={collapsed ? item.label : undefined}
        data-active={active}
        className={cn(
          "peer/menu-button flex h-8 w-full items-center gap-2 overflow-hidden rounded-md p-2 text-start text-sm outline-hidden ring-sidebar-ring transition-[width,height,padding] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0",
          collapsed && "size-8 justify-center p-0",
        )}
      >
        <Icon />
        {!collapsed && <span>{item.label}</span>}
        {!collapsed && item.badge !== undefined && item.badge > 0 && (
          <span className="pointer-events-none ms-auto flex h-5 min-w-5 items-center justify-center rounded-md px-1 text-xs font-medium tabular-nums text-sidebar-foreground select-none">
            {fa(item.badge)}
          </span>
        )}
        {collapsed && item.badge !== undefined && item.badge > 0 && (
          <span className="absolute end-1 top-1 size-1.5 rounded-full bg-destructive" />
        )}
      </Link>
    </li>
  )
}

function SidebarGroup({
  label,
  items,
  pathname,
  collapsed,
  onNavigate,
  children,
}: {
  label?: string
  items: NavItem[]
  pathname: string
  collapsed: boolean
  onNavigate?: () => void
  children?: ReactNode
}) {
  return (
    <div data-slot="sidebar-group" className="relative flex w-full min-w-0 flex-col p-2">
      {label && (
        <div
          data-slot="sidebar-group-label"
          className={cn(
            "flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70 outline-hidden ring-sidebar-ring transition-[margin,opacity] duration-200 ease-linear focus-visible:ring-2",
            collapsed && "-mt-8 opacity-0",
          )}
        >
          {label}
        </div>
      )}
      <div data-slot="sidebar-group-content" className="w-full text-sm">
        {children}
        <ul data-slot="sidebar-menu" className="flex w-full min-w-0 flex-col gap-1">
          {items.map((item) => (
            <SidebarMenuButton
              key={item.href}
              item={item}
              active={pathname === item.href}
              collapsed={collapsed}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      </div>
    </div>
  )
}

export function AdminShell({
  slug,
  reported,
  unread,
  children,
}: {
  slug: string
  reported: number
  unread: number
  children: ReactNode
}) {
  const pathname = usePathname()
  const router = useRouter()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [refreshing, startRefresh] = useTransition()

  useEffect(() => setMobileOpen(false), [pathname])

  const mainItems: NavItem[] = [
    { href: `/${slug}`, label: "خلاصه", icon: LayoutDashboardIcon },
    { href: `/${slug}/sofrehs`, label: "سفره‌ها", icon: DatabaseIcon },
    { href: `/${slug}/activity`, label: "فعالیت", icon: ActivityIcon },
  ]
  const manageItems: NavItem[] = [
    { href: `/${slug}/contacts`, label: "پیام‌ها", icon: MailIcon, badge: unread },
    { href: `/${slug}/reported`, label: "گزارش‌ها", icon: FlagIcon, badge: reported },
  ]
  const systemItems: NavItem[] = [{ href: `/${slug}/settings`, label: "تنظیمات", icon: SettingsIcon }]

  const titles: Record<string, string> = {
    [`/${slug}`]: "خلاصه",
    [`/${slug}/sofrehs`]: "سفره‌ها",
    [`/${slug}/activity`]: "فعالیت",
    [`/${slug}/contacts`]: "پیام‌ها",
    [`/${slug}/reported`]: "گزارش‌ها",
    [`/${slug}/settings`]: "تنظیمات",
  }
  const title = titles[pathname] ?? "مدیریت"

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => null)
    router.refresh()
  }

  function toggleSidebar() {
    if (window.innerWidth < 768) setMobileOpen((v) => !v)
    else setCollapsed((v) => !v)
  }

  function submitSearch(e: FormEvent) {
    e.preventDefault()
    const q = query.trim()
    router.push(q ? `/${slug}/sofrehs?q=${encodeURIComponent(q)}` : `/${slug}/sofrehs`)
  }

  const sidebar = (isCollapsed: boolean, onNavigate?: () => void) => (
    <div data-slot="sidebar-inner" className="flex h-full w-full flex-col bg-sidebar text-sidebar-foreground">
      <div data-slot="sidebar-header" className="flex flex-col gap-2 p-2">
        <ul data-slot="sidebar-menu" className="flex w-full min-w-0 flex-col gap-1">
          <li data-slot="sidebar-menu-item" className="group/menu-item relative">
            <Link
              href={`/${slug}`}
              onClick={onNavigate}
              title={isCollapsed ? "سفره‌مو بچین" : undefined}
              className={cn(
                "peer/menu-button flex h-12 w-full items-center gap-2 overflow-hidden rounded-md p-2 text-start text-sm outline-hidden ring-sidebar-ring transition-[width,height,padding] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0",
                isCollapsed && "size-8 justify-center p-0",
              )}
            >
              <span className="flex aspect-square size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <CommandIcon className="size-4" />
              </span>
              {!isCollapsed && (
                <span className="grid flex-1 text-start text-sm leading-tight">
                  <span className="truncate font-medium">سفره‌مو بچین</span>
                  <span className="truncate text-xs text-sidebar-foreground/70">پنل مدیریت</span>
                </span>
              )}
            </Link>
          </li>
        </ul>
      </div>

      <div data-slot="sidebar-content" className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto">
        <SidebarGroup items={mainItems} pathname={pathname} collapsed={isCollapsed} onNavigate={onNavigate}>
          {!isCollapsed && (
            <div className="mb-2 flex items-center gap-2 px-0">
              <Button
                className="min-w-8 flex-1 bg-primary text-primary-foreground duration-200 ease-linear hover:bg-primary/90 hover:text-primary-foreground active:bg-primary/90 active:text-primary-foreground"
                render={<Link href="/" />}
              >
                <PlusIcon />
                <span>مشاهده‌ی سایت</span>
              </Button>
              <Button
                size="icon"
                variant="outline"
                className="relative size-8 shrink-0"
                render={<Link href={`/${slug}/contacts`} aria-label="پیام‌ها" />}
              >
                <InboxIcon />
                {unread > 0 && <span className="absolute end-1 top-1 size-1.5 rounded-full bg-destructive" />}
                <span className="sr-only">پیام‌ها</span>
              </Button>
            </div>
          )}
        </SidebarGroup>
        <SidebarGroup label="مدیریت" items={manageItems} pathname={pathname} collapsed={isCollapsed} onNavigate={onNavigate} />
        <SidebarGroup label="سیستم" items={systemItems} pathname={pathname} collapsed={isCollapsed} onNavigate={onNavigate} />
      </div>

      <div data-slot="sidebar-footer" className="flex flex-col gap-2 p-2">
        <ul data-slot="sidebar-menu" className="flex w-full min-w-0 flex-col gap-1">
          <li data-slot="sidebar-menu-item" className="group/menu-item relative">
            <button
              type="button"
              onClick={logout}
              title={isCollapsed ? "خروج" : undefined}
              className={cn(
                "peer/menu-button flex h-12 w-full cursor-pointer items-center gap-2 overflow-hidden rounded-md p-2 text-start text-sm outline-hidden ring-sidebar-ring transition-[width,height,padding] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0",
                isCollapsed && "size-8 justify-center p-0",
              )}
            >
              <Avatar className="size-8 rounded-lg">
                <AvatarFallback className="rounded-lg bg-sidebar-accent text-sidebar-accent-foreground">ه</AvatarFallback>
              </Avatar>
              {!isCollapsed && (
                <>
                  <span className="grid flex-1 text-start text-sm leading-tight">
                    <span className="truncate font-medium">هادی</span>
                    <span className="truncate text-xs text-sidebar-foreground/70">مدیر سایت</span>
                  </span>
                  <LogOutIcon className="ms-auto size-4" />
                </>
              )}
            </button>
          </li>
        </ul>
      </div>
    </div>
  )

  return (
    <div
      data-slot="sidebar-wrapper"
      data-collapsible={collapsed ? "icon" : ""}
      style={NEUTRAL_DARK}
      className="group/sidebar-wrapper flex min-h-svh w-full bg-sidebar text-foreground has-data-[variant=inset]:bg-sidebar"
    >
      {/* Desktop sidebar (inset variant) */}
      <aside
        data-slot="sidebar"
        data-variant="inset"
        data-collapsible={collapsed ? "icon" : ""}
        className={cn(
          "sticky top-0 hidden h-svh shrink-0 p-2 transition-[width] duration-200 ease-linear md:flex",
          collapsed ? "w-[calc(3rem+1rem)]" : "w-64",
        )}
      >
        {sidebar(collapsed)}
      </aside>

      {/* Mobile sidebar (sheet) */}
      {mobileOpen && (
        <button
          type="button"
          aria-label="بستن منو"
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        data-slot="sidebar"
        data-mobile="true"
        className={cn(
          "fixed inset-y-0 start-0 z-50 flex h-svh w-72 flex-col transition-transform duration-200 ease-linear md:hidden",
          mobileOpen ? "translate-x-0" : "translate-x-full",
        )}
        aria-hidden={!mobileOpen}
      >
        {sidebar(false, () => setMobileOpen(false))}
      </aside>

      <main
        data-slot="sidebar-inset"
        className="relative flex w-full min-w-0 flex-1 flex-col bg-background md:m-2 md:ms-0 md:rounded-xl md:shadow-sm"
      >
        <header className="flex h-14 shrink-0 items-center gap-2 border-b transition-[width,height] ease-linear">
          <div className="flex w-full items-center gap-1 px-4 lg:gap-2 lg:px-6">
            <Button variant="ghost" size="icon" className="-ms-1 size-7" onClick={toggleSidebar} aria-label="باز و بسته کردن منو">
              <PanelLeftIcon />
            </Button>
            <Separator orientation="vertical" className="mx-2 h-4 data-[orientation=vertical]:h-4" />
            <Breadcrumb className="hidden sm:block">
              <BreadcrumbList>
                <BreadcrumbItem className="hidden md:block">
                  <BreadcrumbLink href={`/${slug}`}>مدیریت</BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator className="hidden md:block" />
                <BreadcrumbItem>
                  <BreadcrumbPage>{title}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
            <h1 className="text-base font-medium sm:hidden">{title}</h1>
            <form onSubmit={submitSearch} className="relative ms-auto hidden w-full max-w-sm md:block">
              <SearchIcon className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="جست‌وجوی سفره‌ها…"
                aria-label="جست‌وجوی سفره‌ها"
                className="ps-8"
              />
            </form>
            <div className="ms-auto flex items-center gap-1 md:ms-0">
              <Button
                variant="ghost"
                size="icon"
                className="size-8 md:hidden"
                render={<Link href={`/${slug}/sofrehs`} aria-label="جست‌وجوی سفره‌ها" />}
              >
                <SearchIcon />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                loading={refreshing}
                onClick={() => startRefresh(() => router.refresh())}
                aria-label="به‌روزرسانی"
              >
                {!refreshing && <RefreshCwIcon />}
              </Button>
              <Button variant="ghost" size="icon" className="hidden size-8 sm:inline-flex" render={<Link href="/" aria-label="مشاهده‌ی سایت" />}>
                <ExternalLinkIcon />
              </Button>
            </div>
          </div>
        </header>
        <div className="flex flex-1 flex-col">
          <div className="@container/main flex flex-1 flex-col gap-2">
            <div className="flex flex-col gap-4 px-4 py-4 md:gap-6 md:py-6 lg:px-6">{children}</div>
          </div>
        </div>
      </main>
    </div>
  )
}
