import { cache } from "react"
import { cookies } from "next/headers"

import type { SofrehLanguage, ThemeVars } from "@/lib/catalog"
import type {
  AdminCounts,
  AdminRates,
  AdminDay,
  AdminExtraStats,
  AdminItem,
  AdminSofreh,
  AdminStats,
  AdminTopSofreh,
  ContactMessage,
  DesignCount,
  HourlyData,
  ItemKindCount,
  ReferralStats,
  SenderContactMessage,
  ServerMetrics,
  StorageStats,
  TopGuest,
} from "@/lib/types"

// Server-only client for the Go backend, which now owns the database, the
// API routes and every SSR page's data. Pages fetch their props from
// /api/page/* here instead of querying SQLite in-process.
//
// BACKEND_URL is read at request time (unlike the next.config rewrites,
// which standalone bakes in at build time — keep both pointing at the same
// backend). In production nginx routes /api/* to Go directly, so browser
// traffic never passes through Next; the rewrites only make a
// single-origin local setup work.
//
// The visitor's cookies are forwarded verbatim: the backend derives the
// guest/contact/admin identity from them exactly as the old route handlers
// did. Nothing is cached (no-store), and React cache() dedupes identical
// calls within one request (layout + page, metadata + page).
//
// A 404 resolves to null (unknown sofreh, wrong admin slug, signed out);
// any other failure throws, so a dead backend is a loud 500, not a page
// that quietly pretends the sofreh does not exist.

const backendUrl = () => (process.env.BACKEND_URL ?? "http://127.0.0.1:3748").replace(/\/+$/, "")

async function fetchPage<T>(path: string, extraHeaders?: Record<string, string>): Promise<T | null> {
  const cookie = (await cookies()).toString()
  const res = await fetch(backendUrl() + path, {
    cache: "no-store",
    headers: {
      accept: "application/json",
      ...(cookie ? { cookie } : {}),
      ...extraHeaders,
    },
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`backend ${path} answered ${res.status}`)
  return (await res.json()) as T
}

// ── Guest / owner / about ───────────────────────────────────

export type GuestMeta = { id: string; name: string; language?: SofrehLanguage }

// The guest page is a static shell; only its title/OG tags are
// per-sofreh and they need just the name. A rename must reach the
// title/OG preview immediately, so this fetch is never cached. It
// It must NOT forward the visitor's cookies: nothing per-guest may enter the shared HTML. The board
// itself is loaded client-side from /api/sofreh/{id}/items + /mine.
export const getGuestMeta = cache(async (id: string): Promise<GuestMeta | null> => {
  const res = await fetch(backendUrl() + "/api/sofreh/" + encodeURIComponent(id) + "/meta", {
    cache: "no-store",
    // A hung backend should surface as the error page, not a page that
    // never answers (the proxy's own meta lookup times out the same way).
    signal: AbortSignal.timeout(5000),
    headers: { accept: "application/json" },
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`backend guest meta answered ${res.status}`)
  return (await res.json()) as GuestMeta
})

export type OwnerPage = { id: string; name: string; themeVars: ThemeVars | null; deletedAt?: number; restoreUntil?: number }

export const getOwnerPage = cache((id: string) => fetchPage<OwnerPage>("/api/page/owner/" + encodeURIComponent(id)))

export type AboutPage = { messages: SenderContactMessage[]; commitSha: string }

export const getAboutPage = cache(() => fetchPage<AboutPage>("/api/page/about"))

// ── Admin ───────────────────────────────────────────────────
// The admin path slug never appears in a backend URL; it travels in the
// X-Admin-Slug header so the backend can answer isAdminPath / 404 without
// the slug landing in its access logs as a path.

export type AdminSession = { role: string; username: string; isAdminPath: boolean; signedIn: boolean; counts: AdminCounts | null }

export const getAdminSession = cache((slug: string) =>
  fetchPage<AdminSession>("/api/page/admin/session", { "x-admin-slug": slug }),
)

// Panel endpoints return the panel component's props as JSON, or an empty
// 404 when signed out (or the slug is wrong). Pages check the session
// first to tell "wrong slug" (404 page) from "signed out" (login form),
// then fetch props; a null here after a signed-in session means the
// session expired between the two calls, so the login form is right.

export type AdminSummaryProps = {
  stats: AdminStats
  extra: AdminExtraStats
  totalGuests: number
  storage: StorageStats
  itemTypes: ItemKindCount[]
  designs: DesignCount[]
  top: AdminTopSofreh[]
  topGuests: TopGuest[]
  referrals: ReferralStats
  series: AdminDay[]
  recent: AdminItem[]
  server: ServerMetrics
  rates: AdminRates
  computedAt: number
}

export type AdminSofrehsProps = { recent: AdminSofreh[]; totalSofrehs: number }

export type AdminActivityProps = { hourly: HourlyData; series: AdminDay[]; items: AdminItem[]; totalItems: number }

export type AdminContactsProps = { contacts: ContactMessage[]; totalContacts: number; unread: number; inboxMore?: boolean }

export type CapacityStats = {
  hourlyCap: number
  creationsLastHour: number
  referralLastHour: number
  r: number
}

export type AdminSettingsProps = {
  fileUploadEnabled: boolean
  audioEnabled: boolean
  videoEnabled: boolean
  carpetThemeEnabled: boolean
  paidItemsEnabled: boolean
  maxSofrehs: number
  sofrehCount: number
  capacity: CapacityStats
  blockedReferrers: { host: string; enabled: boolean }[]
}

export type AdminGalleryItem = { id: string; name: string; createdAt: number }

export type AdminGalleryProps = { total: number; items: AdminGalleryItem[] }

const adminPanel = <T,>(name: string, slug: string) =>
  fetchPage<T>("/api/page/admin/" + name, { "x-admin-slug": slug })

export const getAdminSummary = cache((slug: string) => adminPanel<AdminSummaryProps>("summary", slug))
export const getAdminSofrehs = cache((slug: string) => adminPanel<AdminSofrehsProps>("sofrehs", slug))
export const getAdminActivity = cache((slug: string) => adminPanel<AdminActivityProps>("activity", slug))
export const getAdminContacts = cache((slug: string) => adminPanel<AdminContactsProps>("contacts", slug))
export const getAdminOrders = cache((slug: string) => adminPanel<AdminContactsProps>("orders", slug))
export const getAdminSettings = cache((slug: string) => adminPanel<AdminSettingsProps>("settings", slug))
export const getAdminGallery = cache((slug: string) => adminPanel<AdminGalleryProps>("gallery", slug))
