"use client"

import dynamic from "next/dynamic"
import {
  createContext,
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
// every visited page stays mounted (hidden) so switching back is a
// paint, not a fetch. Data is cached stale-while-revalidate and all
// pages are prefetched on idle, so a click normally lands on warm data.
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
  | "settings"

export const ADMIN_SEGMENTS: Record<AdminPageKey, string> = {
  summary: "",
  activity: "activity",
  traffic: "traffic",
  sofrehs: "sofrehs",
  gallery: "gallery",
  referrals: "referrals",
  contacts: "contacts",
  settings: "settings",
}

const TITLES: Record<AdminPageKey, string> = {
  summary: "مدیریت",
  activity: "مدیریت · فعالیت",
  traffic: "مدیریت · آمار بازدید",
  sofrehs: "مدیریت · سفره‌ها",
  gallery: "مدیریت · گالری",
  referrals: "مدیریت · مرجع‌ها",
  contacts: "مدیریت · پیام‌ها",
  settings: "مدیریت · تنظیمات",
}

// Pages whose props come from a Go page-data endpoint. Traffic and
// referrals fetch their own data client-side already.
const DATA_ENDPOINT: Partial<Record<AdminPageKey, string>> = {
  summary: "summary",
  activity: "activity",
  sofrehs: "sofrehs",
  gallery: "gallery",
  contacts: "contacts",
  settings: "settings",
}

const STALE_MS = 20_000

type Entry = { props: Record<string, unknown>; at: number; version: number }
export type AdminCounts = { sofrehs: number; items: number; unread: number }

type AdminApp = {
  slug: string
  route: AdminPageKey
  pending: AdminPageKey | null
  counts: AdminCounts
  entries: Partial<Record<AdminPageKey, Entry>>
  visited: AdminPageKey[]
  navigate: (key: AdminPageKey) => void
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

function keyFromPath(slug: string, pathname: string): AdminPageKey | null {
  const seg = pathname.replace(`/${slug}`, "").replace(/^\//, "").replace(/\/$/, "")
  const found = (Object.keys(ADMIN_SEGMENTS) as AdminPageKey[]).find((k) => ADMIN_SEGMENTS[k] === seg)
  return found ?? null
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
    typeof window === "undefined" ? "summary" : (keyFromPath(slug, window.location.pathname) ?? "summary"),
  )
  const [pending, setPending] = useState<AdminPageKey | null>(null)
  const [counts, setCounts] = useState(initialCounts)
  const [entries, setEntries] = useState<Partial<Record<AdminPageKey, Entry>>>({})
  const [visited, setVisited] = useState<AdminPageKey[]>([route])
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const inflight = useRef(new Map<AdminPageKey, Promise<boolean>>())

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

  const show = useCallback((key: AdminPageKey) => {
    setRoute(key)
    setPending(null)
    setVisited((prev) => (prev.includes(key) ? prev : [...prev, key]))
    document.title = TITLES[key]
    window.scrollTo({ top: 0 })
  }, [])

  const navigate = useCallback(
    (key: AdminPageKey) => {
      const seg = ADMIN_SEGMENTS[key]
      const url = seg ? `/${slug}/${seg}` : `/${slug}`
      if (window.location.pathname !== url) window.history.pushState(null, "", url)
      if (key === route && !pending) return
      if (entriesRef.current[key] || !DATA_ENDPOINT[key]) {
        // Warm cache (or a self-fetching page): switch this frame,
        // revalidate in the background if the data is stale.
        show(key)
        void fetchPage(key)
      } else {
        // Cold page: keep the current page on screen, light the nav
        // item, and switch the moment data lands.
        setPending(key)
        void fetchPage(key).then((ok) => {
          if (ok) show(key)
          else setPending(null)
        })
      }
    },
    [slug, route, pending, show, fetchPage],
  )

  const prefetch = useCallback(
    (key: AdminPageKey) => {
      void fetchPage(key)
      void PAGE_IMPORTS[key]?.()
    },
    [fetchPage],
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
    setVisited((prev) => (prev.includes(key) ? prev : [...prev, key]))
    if (!props) return
    setEntries((prev) =>
      prev[key] ? prev : { ...prev, [key]: { props, at: Date.now(), version: 0 } },
    )
  }, [])

  // Back/forward buttons.
  useEffect(() => {
    const onPop = () => {
      const key = keyFromPath(slug, window.location.pathname)
      if (!key) return
      if (entriesRef.current[key] || !DATA_ENDPOINT[key]) {
        show(key)
        void fetchPage(key)
      } else {
        setPending(key)
        void fetchPage(key).then((ok) => (ok ? show(key) : setPending(null)))
      }
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [slug, show, fetchPage])

  // Intercept in-panel links (nav, summary shortcuts, sidebar) so they
  // switch client-side instead of triggering an RSC navigation.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as HTMLElement).closest?.("a[href]") as HTMLAnchorElement | null
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin) return
      const key = keyFromPath(slug, url.pathname)
      if (!key) return
      // Capture phase + stopPropagation: Next's Link handler would
      // otherwise start an RSC navigation before this runs.
      e.preventDefault()
      e.stopPropagation()
      navigate(key)
    }
    document.addEventListener("click", onClick, true)
    return () => document.removeEventListener("click", onClick, true)
  }, [slug, navigate])

  // Warm every page on idle: data + JS chunk, one at a time so the
  // prefetch never competes with what is on screen.
  useEffect(() => {
    let cancelled = false
    const keys = (Object.keys(ADMIN_SEGMENTS) as AdminPageKey[]).filter((k) => k !== route)
    const step = (i: number) => {
      if (cancelled || i >= keys.length) return
      const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 300))
      idle(() => {
        if (cancelled) return
        void PAGE_IMPORTS[keys[i]]?.()
        void fetchPage(keys[i]).then(() => step(i + 1))
      })
    }
    step(0)
    return () => {
      cancelled = true
    }
    // Once on mount; route here is only the landing page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const value = useMemo<AdminApp>(
    () => ({ slug, route, pending, counts, entries, visited, navigate, prefetch, refresh, seed }),
    [slug, route, pending, counts, entries, visited, navigate, prefetch, refresh, seed],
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
  settings: () => import("@/components/admin/settings"),
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PageComponent = React.ComponentType<any>
const PAGES: Record<AdminPageKey, PageComponent> = {
  summary: dynamic(() => import("@/components/admin/summary").then((m) => m.SummaryPage)),
  activity: dynamic(() => import("@/components/admin/activity").then((m) => m.ActivityPage)),
  traffic: dynamic(() => import("@/components/admin/umami").then((m) => m.UmamiSection)),
  sofrehs: dynamic(() => import("@/components/admin/sofrehs").then((m) => m.SofrehsPage)),
  gallery: dynamic(() => import("@/components/admin/gallery").then((m) => m.GalleryPage)),
  referrals: dynamic(() => import("@/components/admin/referral-graph").then((m) => m.ReferralsPage)),
  contacts: dynamic(() => import("@/components/admin/contacts").then((m) => m.ContactsPage)),
  settings: dynamic(() => import("@/components/admin/settings").then((m) => m.SettingsPage)),
}

// Rendered by each admin route with that route's server-fetched props.
// Seeds the cache, then renders every visited page (inactive ones
// hidden) so switching back preserves scroll-free instant paint and
// per-page state like search text and reply drafts.
export function AdminHost({
  initial,
  initialProps,
}: {
  initial: AdminPageKey
  initialProps: Record<string, unknown> | null
}) {
  const { slug, route, entries, visited, seed } = useAdminApp()
  useEffect(() => {
    seed(initial, initialProps)
    // Seed once; initialProps identity is the SSR payload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const keys = visited.includes(initial) ? visited : [initial, ...visited]
  return (
    <>
      {keys.map((key) => {
        const Page = PAGES[key]
        const entry = entries[key]
        const props = entry?.props ?? (key === initial ? initialProps : null)
        if (DATA_ENDPOINT[key] && !props) return null
        return (
          <div key={key} hidden={key !== route} className={key === route ? "admin-page-in" : undefined}>
            <Page key={entry?.version ?? 0} slug={slug} {...(props ?? {})} />
          </div>
        )
      })}
    </>
  )
}
