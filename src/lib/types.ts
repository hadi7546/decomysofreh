import type { PublicItem } from "@/lib/catalog"

// Shared wire types for the JSON the Go backend returns (page props and
// client-fetched admin data). These used to live in the deleted server libs
// (db.ts, server-metrics.ts, umami.ts, hafez.ts); the shapes are unchanged,
// so components keep rendering exactly what they rendered before.

export type Ghazal = { id: number; title: string; couplets: [string, string][]; summary: string | null }

export type ContactMessage = {
  preview?: string
  id: string
  contact: string
  telegram: string | null
  message: string
  read: number
  created_at: number
  reply: string | null
  reply_at: number | null
  can_reply: number
  sender_id: string | null
  username: string | null
  sofrehs: { id: string; name: string; username: string | null; created_at: number }[]
  thread: TicketMessage[]
  closed: boolean
  blocked: boolean
  order_related: boolean
}

export type TicketMessage = { id: string; sender: "user" | "admin"; message: string; created_at: number }

export type SenderContactMessage = {
  id: string
  message: string
  reply: string | null
  reply_at: number | null
  created_at: number
  thread: TicketMessage[]
  closed: boolean
}

export type AdminStats = {
  sofrehs: number
  items: number
  sofrehsToday: number
  itemsToday: number
  peopleToday: number
  sofrehsWeek: number
  itemsWeek: number
  pages: number
  fullPages: number
  unread: number
  contacts: number
  avgItems: number
  maxSofrehs: number
}

export type AdminDay = { day: number; sofrehs: number; items: number }

export type AdminSofreh = { id: string; name: string; design: string; created_at: number; items: number; pages: number; last: number; hideNames: boolean; deleted?: boolean }

export type AdminTopSofreh = { id: string; name: string; design: string; items: number; pages: number }

export type AdminItem = { id: string; guest: string; kind: PublicItem["kind"]; sofreh: string; sofrehId: string; created_at: number }

export type ItemKindCount = { kind: string; label: string; n: number }

export type DesignCount = { design: string; label: string; n: number }

export type ReferralStats = {
  total: number
  referred: number
  direct: number
  top: { id: string; name: string; n: number }[]
}

export type ReferralNode = {
  id: string
  name: string
  design: string
  createdAt: number
  referrerId: string | null
  gifts: number
}

export type HourlyCount = { hour: number; n: number }
export type HourlyScope = "today" | "yesterday" | "week" | "all"
export type HourlyData = { hours: HourlyCount[]; top5: HourlyCount[]; total: number }

export type AdminExtraStats = {
  emptySofrehs: number
  legacySofrehs: number
  e2eSofrehs: number
  guestsToday: number
  sofrehsYesterday: number
  itemsYesterday: number
  sofrehsWithFiles: number
  usersTotal: number
  usersWithUsername: number
}

export type AdminCounts = { sofrehs: number; items: number; unread: number; unreadOrders: number; contacts: number }

export type PrefixStats = { count: number; bytes: number }

export type StorageStats = {
  photos: PrefixStats
  video: PrefixStats
  audio: PrefixStats
  files: PrefixStats
  source: "s3" | "local"
}

export type TopGuest = { guest: string; n: number; last: number }

export type SofrehFilter = "all" | "empty" | "full" | "multi" | "files" | "voice" | "upload" | "reported"

export type AdminGuest = { id: string; guest: string; kind: PublicItem["kind"]; page: number; created_at: number; voice: boolean; file: boolean; reported: boolean }

export type ServerMetrics = {
  load: [number, number, number]
  cores: number
  cpuCap: number | null
  hostCpuPct: number
  containerCpuPct: number | null
  memTotal: number
  memUsed: number
  memAvailable: number
  rss: number
  heapUsed: number
  heapTotal: number
}

export type UmamiRange = "today" | "7" | "14" | "30"

export interface UmamiMetric {
  x: string
  y: number
}

export interface UmamiPoint {
  t: number // bucket start, epoch ms
  pageviews: number
  visitors: number
}

export interface UmamiStats {
  range: UmamiRange
  visitors: number
  pageviews: number
  visits: number
  bounces: number
  bounceRate: number // 0-100
  avgTime: number // seconds per visit
  prev: { visitors: number; pageviews: number; visits: number; bounceRate: number; avgTime: number }
  series: UmamiPoint[]
  pages: UmamiMetric[]
  referrers: UmamiMetric[]
  devices: UmamiMetric[]
  browsers: UmamiMetric[]
  countries: UmamiMetric[]
  active: number | null
}

export type RateWindow = { count1m: number; count5m: number; count60m: number; perSec: number; perMin: number }

export type AdminRates = {
  unreadOrders: number
  tasks?: {
    unanswered: number
    orders: number
    claims: number
    pending: number
    failed: number
    reported: number
    today: number
    yesterday: number
    diskUsed: number | null
  }
  requests: RateWindow
  items: RateWindow
  sofrehs: RateWindow
  count: number
  maxSofrehs: number
  remaining: number
  full: boolean
  etaSeconds: number | null
  at: number
  itemsTotal: number
  sofrehsToday: number
  itemsToday: number
  peopleToday: number
  totalGuests: number
  audioCount: number
  unread: number
}
