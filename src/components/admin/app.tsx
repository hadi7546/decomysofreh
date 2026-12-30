"use client"

import { allowed, roleOf, type Role } from "./roles"
import { useVisiblePoll } from "./use-visible-poll"
import dynamic from "next/dynamic"
import { usePathname } from "next/navigation"
import type { AdminContactsProps } from "@/lib/backend"
import {
  Activity,
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"

import { dataEndpoint, pages, pageTitle, segment, type AdminPageKey } from "./pages"
export type { AdminPageKey } from "./pages"

// Client-side admin app. The first page still arrives server-rendered
// with its props (fast first paint, real 404/login gate in the layout),
// but navigation after that never touches Next routing again: the shell
// stays mounted, page data comes straight from the Go admin APIs, and
// visited pages stay mounted inside React <Activity> (bounded, most
// recent few) so switching back is a paint, not a fetch, while their
// effects (polling, listeners) are torn down while hidden. Data is
// cached stale-while-revalidate; only the page under the pointer is
// prefetched, never all of them on idle.
//
// Auth is unchanged: the Go endpoints answer an empty 404 without a
// valid admin session cookie, and no admin data is in any public HTML.

const STALE_MS = 20_000
const EMPTY_PROPS: Record<string, unknown> = {}

type Entry = { props: Record<string, unknown>; at: number; version: number }
export type AdminCounts = { sofrehs: number; items: number; unread: number; unreadOrders?: number }

type AdminApp = {
  role: Role
  username: string
  filter: string
  slug: string
  route: AdminPageKey
  contactId: string | null
  failed: Partial<Record<AdminPageKey, boolean>>
  setUnread: (n: number, orders?: boolean) => void
  drafts: Map<string, string>
  updateInbox: (change: (data: AdminContactsProps) => AdminContactsProps, orders?: boolean) => void
  counts: AdminCounts
  entries: Partial<Record<AdminPageKey, Entry>>
  visited: AdminPageKey[]
  navigate: (key: AdminPageKey, contactId?: string | null, filter?: string) => void
  prefetch: (key: AdminPageKey) => void
  refresh: () => Promise<void>
  seed: (key: AdminPageKey, props: Record<string, unknown> | null) => void
}

const Ctx = createContext<AdminApp | null>(null)

export function useAdminApp(): AdminApp {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error("useAdminApp outside AdminAppProvider")
  return ctx
}

// A ticket lives on its own page under its list: general messages at
// /<slug>/contacts/<id>, product orders at /<slug>/orders/<id>.
function parsePath(slug: string, pathname: string): { key: AdminPageKey; contactId: string | null } | null {
  if (pathname !== `/${slug}` && !pathname.startsWith(`/${slug}/`)) return null
  const seg = pathname.slice(slug.length + 1).replace(/^\//, "").replace(/\/$/, "")
  const ticket = seg.match(/^(contacts|orders)\/(.+)$/)
  if (ticket) {
    try {
      return { key: ticket[1] === "orders" ? "order" : "contact", contactId: decodeURIComponent(ticket[2]) }
    } catch {
      return null
    }
  }
  const found = (Object.keys(pages) as AdminPageKey[]).find(k => segment(k) === seg)
  return found ? { key: found, contactId: null } : null
}

export function AdminAppProvider({
  slug, role: initialRole, username = "",
  initialCounts,
  children,
}: {
  slug: string
  role?: string
  username?: string
  initialCounts: AdminCounts
  children: ReactNode
}) {
  // The initial route is available during SSR too, including ticket IDs.
  const role = roleOf(initialRole)
  const [filter, setFilter] = useState("")
  useEffect(() => setFilter(history.state?.adminFilter ?? ""), [])
  const path = usePathname()
  const [initial] = useState(() => parsePath(slug, path))
  const [route, setRoute] = useState<AdminPageKey>(initial?.key ?? "summary")
  const [contactId, setContactId] = useState<string | null>(initial?.contactId ?? null)
  const [failed, setFailed] = useState<AdminApp["failed"]>({})
  const [counts, setCounts] = useState(initialCounts)
  const [entries, setEntries] = useState<Partial<Record<AdminPageKey, Entry>>>({})
  const [visited, setVisited] = useState<AdminPageKey[]>([route])
  const [drafts] = useState(() => new Map<string, string>())
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const inflight = useRef(new Map<AdminPageKey, Promise<boolean>>())
  const pending = useRef(new Map<AdminPageKey, AbortController>())
  useEffect(() => {
    const requests = pending.current
    return () => requests.forEach(c => c.abort())
  }, [])
  const setUnread = useCallback((unread: number, orders = false) => {
    setCounts(old => orders
      ? (old.unreadOrders === unread ? old : { ...old, unreadOrders: unread })
      : (old.unread === unread ? old : { ...old, unread }))
  }, [])
  const updateInbox = useCallback<AdminApp["updateInbox"]>((change, orders = false) => {
    const key = orders ? "orders" : "contacts"
    pending.current.get(key)?.abort()
    setEntries(prev => {
      const current = prev[key]
      if (!current) return prev
      const props = change(current.props as AdminContactsProps)
      return { ...prev, [key]: { ...current, props, at: Date.now() } }
    })
  }, [])
  const loadChunk = useCallback((key: AdminPageKey) => PAGE_IMPORTS[key]().catch(() => null), [])

  const fetchPage = useCallback(
    (key: AdminPageKey, force = false): Promise<boolean> => {
      const endpoint = dataEndpoint(key)
      if (!endpoint) {
        // Client-fetched screens reload their own data when explicitly refreshed.
        if (force) setEntries(prev => ({ ...prev, [key]: { props: EMPTY_PROPS, at: Date.now(), version: (prev[key]?.version ?? 0) + 1 } }))
        return Promise.resolve(true)
      }
      const entry = entriesRef.current[key]
      if (!force && entry && Date.now() - entry.at < STALE_MS) return Promise.resolve(true)
      const existing = inflight.current.get(key)
      if (!force && existing && !pending.current.get(key)?.signal.aborted) return existing
      pending.current.get(key)?.abort()
      const controller = new AbortController()
      pending.current.set(key, controller)
      const { signal } = controller
      setFailed(old => old[key] ? { ...old, [key]: false } : old)
      const p = fetch(`/api/page/admin/${endpoint}`, { signal, headers: { "x-admin-slug": slug } })
        .then(async (res) => {
          if (signal.aborted) return false
          if (res.status === 404) {
            // Session expired mid-visit: a full reload lands on the
            // login form through the normal server gate.
            window.location.reload()
            return false
          }
          if (!res.ok) return false
          const props = (await res.json()) as Record<string, unknown>
          if (signal.aborted) return false
          if ((key === "contacts" || key === "orders") && typeof props.unread === "number") setUnread(props.unread, key === "orders")
          setEntries((prev) => ({
            ...prev,
            [key]: { props, at: Date.now(), version: (prev[key]?.version ?? 0) + (force ? 1 : 0) },
          }))
          return true
        })
        .catch(() => false)
        .then(ok => {
          if (!ok && !signal.aborted) setFailed(old => ({ ...old, [key]: true }))
          return ok
        })
        .finally(() => {
          if (pending.current.get(key) === controller) {
            inflight.current.delete(key)
            pending.current.delete(key)
          }
        })
      inflight.current.set(key, p)
      return p
    },
    [slug, setUnread],
  )

  const positions = useRef(new Map<AdminPageKey, number>())
  const currentPage = useRef(route)
  const show = useCallback((key: AdminPageKey, nextContactId: string | null = null) => {
    // Settings controls keep local state. Drop their old seed on exit so a
    // return never restores pre-mutation values or a password form.
    if (currentPage.current === "settings" && key !== "settings") {
      pending.current.get("settings")?.abort()
      setEntries(prev => ({ ...prev, settings: undefined }))
    }
    setRoute(key)
    setContactId(nextContactId)
    // Bounded keep-alive: only the most recent pages stay mounted.
    // Evicted pages keep their cached data, so returning is still a
    // fetch-free remount, but the DOM never accumulates every page
    // (charts, gallery images, the referral graph) at once.
    setVisited((prev) => [...prev.filter((k) => k !== key), key].slice(-5))
    document.title = "مدیریت · " + pageTitle(key)
    positions.current.set(currentPage.current, window.scrollY)
    currentPage.current = key
    requestAnimationFrame(() => {
      if (currentPage.current === key) window.scrollTo({ top: key === "contact" || key === "order" ? 0 : positions.current.get(key) ?? 0 })
    })
  }, [])

  const navigate = useCallback(
    (key: AdminPageKey, nextContactId: string | null = null, nextFilter = "") => {
      if (!allowed(role, key)) return
      const seg = segment(key)
      const url = (key === "contact" || key === "order") && nextContactId ? `/${slug}/${seg}/${encodeURIComponent(nextContactId)}` : seg ? `/${slug}/${seg}` : `/${slug}`
      if (key === route && nextContactId === contactId && nextFilter === filter) return
      window.history.pushState({ adminFilter: nextFilter }, "", url)
      setFilter(nextFilter)
      // Switch this frame, always. A cold page shows its skeleton
      // while chunk+data land; staying on the old page until both
      // arrived read as the tap being ignored, worst on mobile
      // where there is no hover prefetch before the tap.
      show(key, nextContactId)
      void loadChunk(key)
      void fetchPage(key)
    },
    [role, filter, slug, route, contactId, show, fetchPage, loadChunk],
  )

  const prefetch = useCallback(
    (key: AdminPageKey) => {
      if (!allowed(role, key)) return
      void fetchPage(key)
      void loadChunk(key)
    },
    [role, fetchPage, loadChunk],
  )

  const sessionVersion = useRef(0)
  const checkSession = useCallback(async (signal?: AbortSignal) => {
    const version = ++sessionVersion.current
    try {
      const res = await fetch("/api/page/admin/session", { signal, headers: { "x-admin-slug": slug } })
      const data = res.ok ? await res.json() : null
      if (signal?.aborted || version !== sessionVersion.current) return
      if (res.status === 404 || (data && (!data.signedIn || data.role !== role || (data.username ?? "") !== username))) {
        location.reload()
      } else if (data?.counts) {
        setCounts(old => Object.keys(data.counts).every(k => data.counts[k] === old[k as keyof AdminCounts]) ? old : data.counts)
      }
    } catch { /* Retry on the next visible poll. */ }
  }, [slug, role, username])
  useVisiblePoll(checkSession, 25000)
  const refresh = useCallback(async () => {
    await Promise.all([fetchPage(route, true), checkSession()])
  }, [route, checkSession, fetchPage])

  const seed = useCallback((key: AdminPageKey, props: Record<string, unknown> | null) => {
    if (!props) return
    const cacheKey = key
    setEntries((prev) =>
      prev[cacheKey] ? prev : { ...prev, [cacheKey]: { props, at: Date.now(), version: 0 } },
    )
  }, [])

  // Back/forward buttons.
  useEffect(() => {
    const onPop = () => {
      const parsed = parsePath(slug, window.location.pathname)
      if (!parsed || !allowed(role, parsed.key)) return
      setFilter(history.state?.adminFilter ?? "")
      const { key, contactId: nextContactId } = parsed
      show(key, nextContactId)
      void loadChunk(key)
      void fetchPage(key)
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [role, slug, show, fetchPage, loadChunk])


  // Intercept in-panel links (nav, summary shortcuts, sidebar) so they
  // switch client-side instead of triggering an RSC navigation.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as HTMLElement).closest?.("a[href]") as HTMLAnchorElement | null
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin) return
      const parsed = parsePath(slug, url.pathname)
      if (!parsed) return
      // Capture phase + stopPropagation: Next's Link handler would
      // otherwise start an RSC navigation before this runs.
      e.preventDefault()
      e.stopPropagation()
      navigate(parsed.key, parsed.contactId)
    }
    document.addEventListener("click", onClick, true)
    return () => document.removeEventListener("click", onClick, true)
  }, [slug, navigate])

  const value = useMemo<AdminApp>(
    () => ({ slug, role, username, filter, route, contactId, failed, setUnread, drafts, updateInbox, counts, entries, visited, navigate, prefetch, refresh, seed }),
    [slug, role, username, filter, route, contactId, failed, setUnread, drafts, updateInbox, counts, entries, visited, navigate, prefetch, refresh, seed],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// Page components, code-split per page. The import functions double as
// chunk prefetchers for intent-based prefetching.
const PAGE_IMPORTS: Record<AdminPageKey, () => Promise<unknown>> = {
  summary: () => import("@/components/admin/summary"),
  activity: () => import("@/components/admin/activity"),
  traffic: () => import("@/components/admin/umami"),
  sofrehs: () => import("@/components/admin/sofrehs"),
  gallery: () => import("@/components/admin/gallery"),
  referrals: () => import("@/components/admin/referral-graph"),
  contacts: () => import("@/components/admin/contacts"),
  contact: () => import("@/components/admin/contacts"),
  orders: () => import("@/components/admin/contacts"),
  order: () => import("@/components/admin/contacts"),
  settings: () => import("@/components/admin/settings"),
  paid: () => import("@/components/admin/paid"),
  items: () => import("@/components/admin/items"),
  gifts: () => import("@/components/admin/gifts"),
  donations: () => import("@/components/admin/donations"),
  users: () => import("@/components/admin/users"),
  diagnostics: () => import("@/components/admin/diagnostics"),
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PageComponent = React.ComponentType<any>
const ChunkLoading = () => (
  <div aria-busy="true" className="space-y-4">
    <div className="h-8 w-44 animate-pulse rounded-lg bg-muted" />
    <div className="h-64 animate-pulse rounded-xl bg-muted" />
  </div>
)
const dyn = (load: () => Promise<{ default: PageComponent }>) => dynamic(load, { loading: ChunkLoading })
const PAGES: Record<AdminPageKey, PageComponent> = {
  summary: dyn(async () => ({ default: (await import("@/components/admin/summary")).SummaryPage })),
  activity: dyn(async () => ({ default: (await import("@/components/admin/activity")).ActivityPage })),
  traffic: dyn(async () => ({ default: (await import("@/components/admin/umami")).UmamiSection })),
  sofrehs: dyn(async () => ({ default: (await import("@/components/admin/sofrehs")).SofrehsPage })),
  gallery: dyn(async () => ({ default: (await import("@/components/admin/gallery")).GalleryPage })),
  referrals: dyn(async () => ({ default: (await import("@/components/admin/referral-graph")).ReferralsPage })),
  contacts: dyn(async () => ({ default: (await import("@/components/admin/contacts")).ContactsPage })),
  contact: dyn(async () => ({ default: (await import("@/components/admin/contacts")).ContactTicketPage })),
  orders: dyn(async () => ({ default: (await import("@/components/admin/contacts")).OrdersPage })),
  order: dyn(async () => ({ default: (await import("@/components/admin/contacts")).ContactTicketPage })),
  settings: dyn(async () => ({ default: (await import("@/components/admin/settings")).SettingsPage })),
  paid: dyn(async () => ({ default: (await import("@/components/admin/paid")).PaidPage })),
  items: dyn(async () => ({ default: (await import("@/components/admin/items")).ItemsPage })),
  gifts: dyn(async () => ({ default: (await import("@/components/admin/gifts")).GiftsPage })),
  donations: dyn(async () => ({ default: (await import("@/components/admin/donations")).DonationsPage })),
  users: dyn(async () => ({ default: (await import("@/components/admin/users")).UsersPage })),
  diagnostics: dyn(async () => ({ default: (await import("@/components/admin/diagnostics")).DiagnosticsPage })),
}

// One mounted page, memoized on its cached props identity: a data
// refresh for another page (or a nav state change) must not re-render
// every kept-alive page, charts and lists included.
const PageSlot = memo(function PageSlot({
  pageKey,
  slug,
  props,
  version,
  contactId,
}: {
  pageKey: AdminPageKey
  slug: string
  props: Record<string, unknown>
  version: number
  contactId: string | null
}) {
  const Page = PAGES[pageKey]
  return <Page key={pageKey === "contact" || pageKey === "order" ? `${version}:${contactId ?? ""}` : version} slug={slug} contactId={contactId} {...props} />
})

// Rendered by each admin route with that route's server-fetched props.
// Seeds the cache, then renders the bounded set of visited pages,
// inactive ones inside <Activity mode="hidden">: state and DOM are
// preserved for an instant switch back, but effects (the summary
// rates poll, graph listeners) are destroyed while hidden instead of
// running forever behind display:none.
export function AdminHost({
  initial,
  initialProps,
}: {
  initial: AdminPageKey
  initialProps: Record<string, unknown> | null
}) {
  const { slug, route, contactId, entries, visited, seed, failed, refresh, prefetch } = useAdminApp()
  const [seeded, setSeeded] = useState(false)
  const activeKey = route
  useEffect(() => {
    if (!initialProps) prefetch(initial)
    seed(initial, initialProps)
    setSeeded(true)
    // Seed once; initialProps identity is the SSR payload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <>
      {failed[activeKey] && entries[activeKey] && <p role="alert" className="mb-4 text-sm text-destructive">
        اطلاعات به‌روز نشد. آخرین اطلاعات دریافتی نمایش داده می‌شود.
        <button className="ms-3 font-bold text-gold" onClick={refresh}>تلاش دوباره</button>
      </p>}
      {visited.map((key) => {
        // The referral graph alone is ~9k SVG nodes and the gallery
        // holds dozens of decoded images; keeping either mounted
        // behind the current page taxes every style/layout pass.
        // They unmount on leave and remount from cache on return.
        if ((key === "settings" || key === "referrals" || key === "gallery" || key === "contact" || key === "order") && key !== route) return null
        const cacheKey = key
        const entry = entries[cacheKey]
        const props = entry?.props ?? (!seeded && key === initial ? initialProps : null)
        if (failed[cacheKey] && key === route && !props) {
          return <div key={key} role="alert" className="rounded-2xl border bg-card p-8 text-center text-sm">
            دریافت اطلاعات انجام نشد.
            <button className="ms-3 font-bold text-gold" onClick={refresh}>تلاش دوباره</button>
          </div>
        }
        if (dataEndpoint(key) && !props) {
          return key === route ? (
            <div key={key} aria-busy="true" className="space-y-4">
              <div className="h-8 w-44 animate-pulse rounded-lg bg-muted" />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0,1,2,3].map((i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />)}</div>
              <div className="h-64 animate-pulse rounded-xl bg-muted" />
            </div>
          ) : null
        }
        return (
          <Activity key={key} mode={key === route ? "visible" : "hidden"}>
            <PageSlot pageKey={key} slug={slug} props={props ?? EMPTY_PROPS} version={entry?.version ?? 0} contactId={key === "contact" || key === "order" ? contactId : null} />
          </Activity>
        )
      })}
    </>
  )
}
