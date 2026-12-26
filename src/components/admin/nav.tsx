"use client"

import { useEffect, useRef, useState } from "react"
import { BookOpen, ExternalLink, LogOut, Menu, Search, X } from "lucide-react"
import { groups, pages, segment, shortcuts, type Destination } from "./pages"
import { Logo } from "@/components/logo"
import { useAdminApp } from "./app"
import { fa } from "@/lib/format"
import { cn } from "@/lib/utils"

function NavLink({ id, compact }: { id: Destination; compact?: boolean }) {
  const { slug, counts, route, prefetch } = useAdminApp()
  const [label, Icon] = pages[id]
  const active = (route === "contact" ? "contacts" : route === "order" ? "orders" : route) === id
  const badge = id === "contacts" ? counts.unread : id === "orders" ? counts.unreadOrders ?? 0 : 0
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const cancel = () => clearTimeout(timer.current)
  useEffect(() => () => clearTimeout(timer.current), [])
  const warm = () => { if (!active) prefetch(id) }
  return (
    <a
      href={id === "summary" ? `/${slug}` : `/${slug}/${segment(id)}`}
      onMouseEnter={() => { timer.current = setTimeout(warm, 100) }}
      onMouseLeave={cancel}
      onFocus={warm}
      onTouchStart={warm}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center rounded-xl transition-colors",
        compact ? "flex-col justify-center gap-1 py-2 text-[11px]" : "h-10 gap-3 px-3 text-sm [@media(max-height:820px)]:h-9",
        active ? "bg-accent font-bold text-gold" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <span className="relative">
        <Icon className="size-[19px]" strokeWidth={active ? 2.2 : 1.8} />
        {compact && badge > 0 && <span className="absolute -end-1 -top-0.5 size-2 rounded-full bg-rose-400" />}
      </span>
      {label}
      {!compact && badge > 0 && (
        <span className="ms-auto rounded-md bg-gold/15 px-1.5 text-xs leading-5 font-bold text-gold">{fa(badge)}</span>
      )}
    </a>
  )
}

async function logout() {
  const res = await fetch("/api/admin/logout", { method: "POST" }).catch(() => null)
  if (res?.ok || res?.status === 404) window.location.reload()
  else window.alert("خروج انجام نشد. دوباره تلاش کنید.")
}

const utilityStyle = "flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"

function Utilities() {
  return (
    <>
      <a className={utilityStyle} href="/story" target="_blank" rel="noreferrer"><BookOpen className="size-[18px]" />قصه و نمودار یلدا</a>
      <a className={utilityStyle} href="/" target="_blank" rel="noreferrer"><ExternalLink className="size-[18px]" />مشاهده سایت</a>
      <button className={utilityStyle} onClick={logout}><LogOut className="size-[18px]" />خروج از حساب</button>
    </>
  )
}

export function Sidebar() {
  const { slug } = useAdminApp()
  return (
    <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col overflow-y-auto border-e bg-card px-4 pb-4 [scrollbar-width:thin] lg:flex xl:w-60">
      <a href={`/${slug}`} className="flex min-h-20 items-center [@media(max-height:820px)]:min-h-16 gap-2 border-b px-1">
        <Logo className="size-11" />
        <span className="font-black">سفره‌مو بچین<span className="block text-xs font-medium text-muted-foreground">پنل مدیریت</span></span>
      </a>
      <nav aria-label="مدیریت" className="mb-3">
        {groups.map(([group, ids]) => (
          <section key={group} className="mt-5 space-y-0.5 [@media(max-height:820px)]:mt-3">
            <h2 className="mb-2 px-3 text-xs font-medium text-muted-foreground">{group}</h2>
            {ids.map(id => <NavLink key={id} id={id} />)}
          </section>
        ))}
      </nav>
      <div className="mt-auto grid border-t pt-3">
        <NavLink id="settings" />
        <Utilities />
      </div>
    </aside>
  )
}

export function MobileNav({ open }: { open: () => void }) {
  const { route } = useAdminApp()
  return (
    <nav aria-label="مدیریت موبایل" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-card px-1 pt-1 pb-[max(4px,env(safe-area-inset-bottom))] lg:hidden">
      {shortcuts.map(id => <NavLink key={id} id={id} compact />)}
      <button onClick={open} className={cn("flex flex-col items-center justify-center gap-1 rounded-xl text-[11px]", route !== "contact" && route !== "order" && !shortcuts.includes(route) ? "bg-accent font-bold text-gold" : "text-muted-foreground")}>
        <Menu className="size-5" />بیشتر
      </button>
    </nav>
  )
}

const normalize = (s: string) => s.toLowerCase().replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\s\u200c]/g, "")

export function PagePicker({ close, focusSearch }: { close: () => void; focusSearch: boolean }) {
  const { navigate, route } = useAdminApp()
  const ref = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState("")
  const [index, setIndex] = useState(0)
  const results = (Object.keys(pages) as Destination[]).filter(key => normalize(key + pages[key][0]).includes(normalize(query)))
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    if (focusSearch) dialog.querySelector("input")?.focus()
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => { document.body.style.overflow = previous; dialog.close() }
  }, [focusSearch])
  useEffect(() => {
    ref.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" })
  }, [index, query])
  function choose(key: Destination) {
    close()
    navigate(key)
  }
  return (
    <dialog ref={ref} aria-label="رفتن به بخش" onCancel={close} onClick={e => { if (e.target === e.currentTarget) close() }}
      className="fixed inset-x-0 top-[8dvh] mx-auto max-h-[84dvh] w-[min(30rem,94vw)] rounded-2xl border bg-popover text-foreground shadow-xl backdrop:bg-black/50">
      <div>
        <div className="sticky top-0 flex items-center gap-3 border-b bg-popover px-4 py-3">
          <button className="grid size-11 place-items-center rounded-xl hover:bg-muted" onClick={close} aria-label="بستن"><X className="size-5" /></button>
          <input role="combobox" aria-controls="admin-options" aria-expanded="true" aria-activedescendant={results[index] && "go-" + results[index]}
            className="min-w-0 flex-1 outline-none" placeholder="جست‌وجو در بخش‌ها…" aria-label="جست‌وجو در بخش‌ها" value={query}
            onChange={e => { setQuery(e.target.value); setIndex(0) }}
            onKeyDown={e => {
              if (!results.length || e.nativeEvent.isComposing) return
              if (e.key === "Enter") choose(results[index])
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault()
                setIndex(i => (i + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length)
              }
            }} />
          <Search className="size-5 text-muted-foreground" />
        </div>
        <div id="admin-options" role="listbox" className="p-2">
          {results.map((id, i) => {
            const [label, Icon] = pages[id]
            const group = groups.find(([, ids]) => ids[0] === id)?.[0]
            return <div key={id} role="presentation">
              {!query && group && <div role="presentation" className="px-3 pt-3 pb-1 text-xs font-bold text-muted-foreground">{group}</div>}
              <button id={"go-" + id} role="option" aria-selected={i === index} onClick={() => choose(id)}
              className="flex w-full scroll-mt-14 items-center gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-muted aria-selected:bg-accent aria-selected:text-gold">
              <Icon className="size-4" />{label}{id === route && <span className="ms-auto text-xs">صفحه فعلی</span>}
              </button>
            </div>
          })}
          {!results.length && <p className="py-6 text-center text-sm text-muted-foreground">بخشی پیدا نشد.</p>}
        </div>
        {!query && <div className="grid grid-cols-2 border-t p-2 lg:hidden"><Utilities /></div>}
      </div>
    </dialog>
  )
}
