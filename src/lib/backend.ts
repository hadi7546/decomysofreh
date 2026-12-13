import { cache } from "react"
import { cookies } from "next/headers"

import type { PublicItem, Sofreh, ThemeVars } from "@/lib/catalog"
import type {
  AdminCounts,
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

export type GuestPage = {
  sofreh: { id: string; name: string }
  pages: { sofreh: Sofreh; items: PublicItem[] }[]
  allowFile: boolean
  allowAudio: boolean
  themeVars: ThemeVars | null
}

// The guest page is ISR-cached, so this fetch must be cacheable too and
// must NOT forward the visitor's cookies: nothing per-guest may enter
// the shared HTML. The guest's own item is fetched client-side from
// /api/sofreh/{id}/mine instead. Everything else stays no-store.
export const getGuestPage = cache(async (id: string): Promise<GuestPage | null> => {
  const res = await fetch(backendUrl() + "/api/page/guest/" + encodeURIComponent(id), {
    next: { revalidate: 10 },
    headers: { accept: "application/json" },
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`backend guest page answered ${res.status}`)
  return (await res.json()) as GuestPage
})

export type OwnerPage = { id: string; name: string; themeVars: ThemeVars | null }

export const getOwnerPage = cache((id: string) => fetchPage<OwnerPage>("/api/page/owner/" + encodeURIComponent(id)))

export type AboutPage = { messages: SenderContactMessage[]; commitSha: string }

export const getAboutPage = cache(() => fetchPage<AboutPage>("/api/page/about"))

// ── Admin ───────────────────────────────────────────────────
// The admin path slug never appears in a backend URL; it travels in the
// X-Admin-Slug header so the backend can answer isAdminPath / 404 without
// the slug landing in its access logs as a path.

export type AdminSession = { isAdminPath: boolean; signedIn: boolean; counts: AdminCounts | null }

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
}

export type AdminSofrehsProps = { recent: AdminSofreh[]; totalSofrehs: number }

export type AdminActivityProps = { hourly: HourlyData; series: AdminDay[]; items: AdminItem[]; totalItems: number }

export type AdminContactsProps = { contacts: ContactMessage[]; totalContacts: number; unread: number }

export type AdminSettingsProps = {
  fileUploadEnabled: boolean
  audioEnabled: boolean
  carpetThemeEnabled: boolean
  maxSofrehs: number
  sofrehCount: number
  blockedReferrers: string
}

export type AdminGalleryItem = { id: string; name: string; createdAt: number }

export type AdminGalleryProps = { total: number; items: AdminGalleryItem[] }

const adminPanel = <T,>(name: string, slug: string) =>
  fetchPage<T>("/api/page/admin/" + name, { "x-admin-slug": slug })

export const getAdminSummary = cache((slug: string) => adminPanel<AdminSummaryProps>("summary", slug))
export const getAdminSofrehs = cache((slug: string) => adminPanel<AdminSofrehsProps>("sofrehs", slug))
export const getAdminActivity = cache((slug: string) => adminPanel<AdminActivityProps>("activity", slug))
export const getAdminContacts = cache((slug: string) => adminPanel<AdminContactsProps>("contacts", slug))
export const getAdminSettings = cache((slug: string) => adminPanel<AdminSettingsProps>("settings", slug))
export const getAdminGallery = cache((slug: string) => adminPanel<AdminGalleryProps>("gallery", slug))
