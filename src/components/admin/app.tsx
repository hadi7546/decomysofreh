"use client"

import dynamic from "next/dynamic"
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

export type AdminPageKey =
  | "summary"
  | "activity"
  | "traffic"
  | "sofrehs"
  | "gallery"
  | "referrals"
  | "contacts"
  | "contact"
  | "settings"
  | "paid"
  | "items"
  | "gifts"
  | "users"
  | "donations"

export const ADMIN_SEGMENTS: Record<AdminPageKey, string> = {
  summary: "",
  activity: "activity",
  traffic: "traffic",
  sofrehs: "sofrehs",
  gallery: "gallery",
  referrals: "referrals",
  contacts: "contacts",
  contact: "contacts",
  settings: "settings",
  paid: "paid",
  items: "items",
  gifts: "gifts",
  users: "users",
  donations: "donations",
}

const TITLES: Record<AdminPageKey, string> = {
  summary: "مدیریت",
  activity: "مدیریت · فعالیت",
  traffic: "مدیریت · آمار بازدید",
  sofrehs: "مدیریت · سفره‌ها",
  gallery: "مدیریت · گالری",
  referrals: "مدیریت · مرجع‌ها",
  contacts: "مدیریت · پیام‌ها",
  contact: "مدیریت · پیام‌ها",
  settings: "مدیریت · تنظیمات",
  paid: "مدیریت · چیدنی‌های پولی",
  items: "مدیریت · چیدنی‌ها",
  gifts: "مدیریت · هدیه‌ها",
  users: "مدیریت · کاربرها",
  donations: "مدیریت · دونیت‌ها",
}

// Pages whose props come from a Go page-data endpoint. Traffic and
// referrals fetch their own data client-side already.
const DATA_ENDPOINT: Partial<Record<AdminPageKey, string>> = {
  summary: "summary",
  activity: "activity",
  sofrehs: "sofrehs",
  gallery: "gallery",
  contacts: "contacts",
  contact: "contacts",
  settings: "settings",
}

const STALE_MS = 20_000
const EMPTY_PROPS: Record<string, unknown> = {}

type Entry = { props: Record<string, unknown>; at: number; version: number }
export type AdminCounts = { sofrehs: number; items: number; unread: number }

type AdminApp = {
  slug: string
  route: AdminPageKey
  contactId: string | null
  pending: AdminPageKey | null
  counts: AdminCounts
  entries: Partial<Record<AdminPageKey, Entry>>
  visited: AdminPageKey[]
  navigate: (key: AdminPageKey, contactId?: string | null) => void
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

// A ticket lives on its own page under the list: /<slug>/contacts/<id>.
function parsePath(slug: string, pathname: string): { key: AdminPageKey; contactId: string | null } | null {
  const seg = pathname.replace(`/${slug}`, "").replace(/^\//, "").replace(/\/$/, "")
  const ticket = seg.match(/^contacts\/(.+)$/)
  if (ticket) return { key: "contact", contactId: decodeURIComponent(ticket[1]) }
  const found = (Object.keys(ADMIN_SEGMENTS) as AdminPageKey[]).find((k) => k !== "contact" && ADMIN_SEGMENTS[k] === seg)
  return found ? { key: found, contactId: null } : null
}

export function AdminAppProvider({
  slug,
  initialCounts,
  children,
}: {
  slug: string
  initialCounts: AdminCounts
  children: ReactNode
}) {
  const [route, setRoute] = useState<AdminPageKey>(() =>
    typeof window === "undefined" ? "summary" : (parsePath(slug, window.location.pathname)?.key ?? "summary"),
  )
  const [contactId, setContactId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : (parsePath(slug, window.location.pathname)?.contactId ?? null),
  )
  const [pending, setPending] = useState<AdminPageKey | null>(null)
  // The server render has no window, so its route is "summary"; on a direct
  // load of a sub-page React keeps that hydrated state. Sync from the URL
  // once on mount so e.g. /<admin>/donations opens the right page.
  useEffect(() => {
    const parsed = parsePath(slug, window.location.pathname)
    if (parsed) {
      setRoute(parsed.key)
      setContactId(parsed.contactId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [counts, setCounts] = useState(initialCounts)
  const [entries, setEntries] = useState<Partial<Record<AdminPageKey, Entry>>>({})
  const [visited, setVisited] = useState<AdminPageKey[]>([route])
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const inflight = useRef(new Map<AdminPageKey, Promise<boolean>>())
  const loadedChunks = useRef(new Set<AdminPageKey>())
  const loadChunk = useCallback((key: AdminPageKey) => {
    const p = PAGE_IMPORTS[key]?.() ?? Promise.resolve()
    void p.then(() => loadedChunks.current.add(key)).catch(() => {})
    return p
  }, [])

  const fetchPage = useCallback(
    (key: AdminPageKey, force = false): Promise<boolean> => {
      const endpoint = DATA_ENDPOINT[key]
      if (!endpoint) return Promise.resolve(true)
      const entry = entriesRef.current[key]
      if (!force && entry && Date.now() - entry.at < STALE_MS) return Promise.resolve(true)
      const existing = inflight.current.get(key)
      if (existing) return existing
      const p = fetch(`/api/page/admin/${endpoint}`, { headers: { "x-admin-slug": slug } })
        .then(async (res) => {
          if (res.status === 404) {
            // Session expired mid-visit: a full reload lands on the
            // login form through the normal server gate.
            window.location.reload()
            return false
          }
          if (!res.ok) return false
          const props = (await res.json()) as Record<string, unknown>
          setEntries((prev) => ({
            ...prev,
            [key]: { props, at: Date.now(), version: (prev[key]?.version ?? 0) + (force ? 1 : 0) },
          }))
          return true
        })
        .catch(() => false)
        .finally(() => inflight.current.delete(key))
      inflight.current.set(key, p)
      return p
    },
    [slug],
  )

  const show = useCallback((key: AdminPageKey, nextContactId: string | null = null) => {
    setRoute(key)
    setContactId(nextContactId)
    setPending(null)
    // Bounded keep-alive: only the most recent pages stay mounted.
    // Evicted pages keep their cached data, so returning is still a
    // fetch-free remount, but the DOM never accumulates all 8 pages
    // (charts, gallery images, the referral graph) at once.
    setVisited((prev) => [...prev.filter((k) => k !== key), key].slice(-8))
    document.title = TITLES[key]
    window.scrollTo({ top: 0 })
  }, [])

  const navigate = useCallback(
    (key: AdminPageKey, nextContactId: string | null = null) => {
      const seg = ADMIN_SEGMENTS[key]
      const url = key === "contact" && nextContactId ? `/${slug}/contacts/${encodeURIComponent(nextContactId)}` : seg ? `/${slug}/${seg}` : `/${slug}`
      if (window.location.pathname !== url) window.history.pushState(null, "", url)
      if (key === route && nextContactId === contactId && !pending) return
      // The ticket page reads the same props as the list; seed it from
      // the list cache so opening a ticket is a paint, not a fetch.
      if (key === "contact" && !entriesRef.current.contact && entriesRef.current.contacts) {
        entriesRef.current = { ...entriesRef.current, contact: entriesRef.current.contacts }
        setEntries(entriesRef.current)
      }
      // Switch this frame, always. A cold page shows its skeleton
      // while chunk+data land; staying on the old page until both
      // arrived read as the tap being ignored, worst on mobile
      // where there is no hover prefetch before the tap.
      show(key, nextContactId)
      void loadChunk(key).catch(() => null)
      void fetchPage(key)
    },
    [slug, route, contactId, pending, show, fetchPage, loadChunk],
  )

  const prefetch = useCallback(
    (key: AdminPageKey) => {
      void fetchPage(key)
      void loadChunk(key)
    },
    [fetchPage, loadChunk],
  )

  const refresh = useCallback(async () => {
    await Promise.all([
      fetchPage(route, true),
      fetch("/api/page/admin/session", { headers: { "x-admin-slug": slug } })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d?.counts && setCounts(d.counts))
        .catch(() => {}),
    ])
  }, [route, slug, fetchPage])

  const seed = useCallback((key: AdminPageKey, props: Record<string, unknown> | null) => {
    loadedChunks.current.add(key)
    setVisited((prev) => (prev.includes(key) ? prev : [...prev, key].slice(-8)))
    if (!props) return
    setEntries((prev) =>
      prev[key] ? prev : { ...prev, [key]: { props, at: Date.now(), version: 0 } },
    )
  }, [])

  // Back/forward buttons.
  useEffect(() => {
    const onPop = () => {
      const parsed = parsePath(slug, window.location.pathname)
      if (!parsed) return
      const { key, contactId: nextContactId } = parsed
      show(key, nextContactId)
      void loadChunk(key).catch(() => null)
      void fetchPage(key)
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [slug, show, fetchPage, loadChunk])


  // Warm every page chunk + data endpoint one at a time while idle,
  // so the first tap on any nav item is a paint, not a download.
  // Sequential on purpose: parallel warming was the old request
  // storm. Data endpoints are server-cached SWR, so this is cheap.
  useEffect(() => {
    let cancelled = false
    const order: AdminPageKey[] = ["contacts", "sofrehs", "activity", "settings", "gallery", "items", "paid", "users", "donations", "gifts", "referrals", "summary"]
    const idle = (cb: () => void) => {
      const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback
      if (ric) ric(cb, { timeout: 4000 })
      else setTimeout(cb, 1500)
    }
    const step = (i: number) => {
      if (cancelled || i >= order.length) return
      idle(() => {
        if (cancelled) return
        void Promise.all([loadChunk(order[i]).catch(() => null), fetchPage(order[i])]).then(() => step(i + 1))
      })
    }
    const t = setTimeout(() => step(0), 2500)
    return () => { cancelled = true; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
    () => ({ slug, route, contactId, pending, counts, entries, visited, navigate, prefetch, refresh, seed }),
    [slug, route, contactId, pending, counts, entries, visited, navigate, prefetch, refresh, seed],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// Page components, code-split per page. The import functions double as
// chunk prefetchers for hover/idle warming.
const PAGE_IMPORTS: Record<AdminPageKey, () => Promise<unknown>> = {
  summary: () => import("@/components/admin/summary"),
  activity: () => import("@/components/admin/activity"),
  traffic: () => import("@/components/admin/umami"),
  sofrehs: () => import("@/components/admin/sofrehs"),
  gallery: () => import("@/components/admin/gallery"),
  referrals: () => import("@/components/admin/referral-graph"),
  contacts: () => import("@/components/admin/contacts"),
  contact: () => import("@/components/admin/contacts"),
  settings: () => import("@/components/admin/settings"),
  paid: () => import("@/components/admin/paid"),
  items: () => import("@/components/admin/items"),
  gifts: () => import("@/components/admin/gifts"),
  donations: () => import("@/components/admin/donations"),
  users: () => import("@/components/admin/users"),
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
  settings: dyn(async () => ({ default: (await import("@/components/admin/settings")).SettingsPage })),
  paid: dyn(async () => ({ default: (await import("@/components/admin/paid")).PaidPage })),
  items: dyn(async () => ({ default: (await import("@/components/admin/items")).ItemsPage })),
  gifts: dyn(async () => ({ default: (await import("@/components/admin/gifts")).GiftsPage })),
  donations: dyn(async () => ({ default: (await import("@/components/admin/donations")).DonationsPage })),
  users: dyn(async () => ({ default: (await import("@/components/admin/users")).UsersPage })),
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
  return <Page key={pageKey === "contact" ? `${version}:${contactId ?? ""}` : version} slug={slug} contactId={contactId} {...props} />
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
  const { slug, route, contactId, entries, visited, seed } = useAdminApp()
  useEffect(() => {
    seed(initial, initialProps)
    // Seed once; initialProps identity is the SSR payload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const keys = visited.includes(initial) ? visited : [initial, ...visited]
  return (
    <>
      {keys.map((key) => {
        // The referral graph alone is ~9k SVG nodes and the gallery
        // holds dozens of decoded images; keeping either mounted
        // behind the current page taxes every style/layout pass.
        // They unmount on leave and remount from cache on return.
        if ((key === "referrals" || key === "gallery") && key !== route) return null
        const entry = entries[key]
        const props = entry?.props ?? (key === initial ? initialProps : null)
        if (DATA_ENDPOINT[key] && !props) {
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
            <PageSlot pageKey={key} slug={slug} props={props ?? EMPTY_PROPS} version={entry?.version ?? 0} contactId={contactId} />
          </Activity>
        )
      })}
    </>
  )
}
