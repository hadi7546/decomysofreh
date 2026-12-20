export const CARPETS = {
  toranj: "ترنج‌دار",
  kashan: "کاشان",
  qashqai: "قشقایی",
  termeh: "ترمه",
  gelim: "گلیم",
  lori: "لری",
  balochi: "بلوچی",
  golvani: "گلونی",
} as const

export const ITEMS = {
  watermelon: "قاچ هندونه",
  pomegranate: "انار",
  ajil: "آجیل",
  tangerine: "ظرف آجیل",
  persimmon: "خرمالو",
  beetroot: "لبو داغ",
  candle: "شمع و شمعدون",
  tea: "چای و سماور",
  teaglass: "چای کمرباریک",
  divan: "دیوان حافظ (فال)",
  shirini: "شیرینی",
  basloogh: "باسلوق",
  masghati: "مسقطی",
  pumpkin: "کدو حلوایی پخته",
  termeh: "پارچه ترمه",
  chocolate: "قندون شکلات",
  pinecone: "انار طلایی",
  flowerpot: "گل و گلدون",
} as const

export type CarpetKey = keyof typeof CARPETS

// Cacheable images (sofreh photos, carpets, gift art) load from the CDN
// host, whose vhost serves only those paths and 404s everything else, so
// no private response can ever be cached there. API data fetching stays
// same-origin, and so do OG/meta images for crawlers. Override at build
// time with NEXT_PUBLIC_CDN_BASE (empty string means same-origin).
export const CDN_BASE = (process.env.NEXT_PUBLIC_CDN_BASE ?? "https://cdn.decomysofreh.ir").replace(/\/$/, "")

// Pre-rendered carpet image (served by the Go backend at /api/design/<key>):
// the art is drawn once on the server instead of as inline SVG on every phone.
// Widths: 240 picker thumbnail, 540 board, 1080 board at full phone width.
// The CDN vhost serves design/item art as immutable for a year, so the
// URL itself carries the art version: bump this whenever the carpet or
// gift art changes, or returning visitors keep the old drawing.
export const ART_VERSION = 9
export const designImage = (key: CarpetKey, w: 240 | 540 | 1080) => CDN_BASE + "/api/design/" + key + "?w=" + w + "&v=" + ART_VERSION
export const itemArtImage = (kind: ItemKind, artRev?: string) =>
  CDN_BASE + "/api/item-art/" + kind + "?v=" + (artRev ? "custom-" + artRev : ART_VERSION)

// Admin-editable چیدنی config (name / enabled / order / paid price /
// custom-art revision), served by the Go backend from settings so
// changes reach the guest picker without a deploy. Kind ids stay
// stable, so already-placed items keep rendering when an item is
// renamed or disabled.
export type ItemConfigEntry = {
  kind: ItemKind
  name: string
  enabled: boolean
  order: number
  paid?: boolean
  price?: number
  artRev?: string
}
export type ItemKind = keyof typeof ITEMS

// Paid gifts, paid through Daramet (daramet.com/decomysofreh). Amounts in Toman.
// Default paid-gift prices in Toman. The admin can override them and the
// guest page receives the effective values from /api/sofreh/{id}/mine.
// Placeholder prices for beetroot/teaglass/tangerine (ظرف آجیل) match existing
// tiers until Hadi sets theirs; admin can override all of these.
export const PAID_ITEMS: Partial<Record<ItemKind, number>> = {
  chocolate: 50000,
  pinecone: 100000,
  flowerpot: 75000,
  beetroot: 50000,
  teaglass: 75000,
  tangerine: 50000,
}
export type PaidPrices = Partial<Record<ItemKind, number>>

export const LIMITS = { name: 40, message: 20000 }

export type PublicItem = { id: string; kind: ItemKind; x: number; y: number; guest: string; fileName?: string; fileSize?: number; admin?: boolean }
// The language guests see this sofreh in, picked by the owner in
// settings. "fa" is the default; "en" renders the shared guest page
// (and its share text/card) in English. Home and owner stay Persian.
export type SofrehLanguage = "fa" | "en"
export type Sofreh = { id: string; username?: string | null; name: string; design: CarpetKey | "upload"; image: string | null; pubKey: string | null; hideNames: boolean; usernameShare?: boolean; public?: boolean; language?: SofrehLanguage; cat?: boolean; catPaid?: boolean; catPosition?: CatPosition; catMovable?: boolean; catX?: number | null; catY?: number | null; snow?: boolean; snowPaid?: boolean; snowEnabled?: boolean }

// Snow effect: a paid owner extra, bought in the effects section.
export const SNOW_PRICE = 150000
export const CAT_PRICE = 200000
export const DECOR_BUNDLE_PRICE = 250000
export type CatPosition = "bottom-left" | "bottom-right" | "middle-left" | "middle-right" | "top-left" | "top-right"
export const CAT_POSITIONS: { id: CatPosition; label: string }[] = [
  { id: "top-right", label: "بالای راست" },
  { id: "top-left", label: "بالای چپ" },
  { id: "middle-right", label: "وسط راست" },
  { id: "middle-left", label: "وسط چپ" },
  { id: "bottom-right", label: "پایین راست" },
  { id: "bottom-left", label: "پایین چپ" },
]


// English names for the same items, shown when the owner set the
// sofreh language to English. Kind ids stay stable either way.
export const ITEMS_EN: Record<ItemKind, string> = {
  watermelon: "Watermelon slice",
  pomegranate: "Pomegranate",
  ajil: "Mixed nuts",
  tangerine: "Bowl of nuts",
  persimmon: "Persimmon",
  beetroot: "Hot beetroot",
  candle: "Candle",
  tea: "Tea and samovar",
  teaglass: "Tea glass",
  divan: "Divan of Hafez (fal)",
  shirini: "Sweets",
  basloogh: "Baslogh",
  masghati: "Masghati",
  pumpkin: "Baked pumpkin",
  termeh: "Termeh cloth",
  chocolate: "Chocolate bowl",
  pinecone: "Golden pomegranate",
  flowerpot: "Flower pot",
}

// CSS variable overrides that theme a sofreh page after its design
// (computed by the Go backend, applied to the page container)
export type ThemeVars = Record<string, string>

// English human file size; n is bytes
export const humanSizeEn = (n: number) => {
  if (n < 1024) return n + " bytes"
  if (n < 1024 * 1024) return Math.round(n / 1024) + " KB"
  return Math.round((n / (1024 * 1024)) * 10) / 10 + " MB"
}

// Persian human file size; n is bytes
export const humanSize = (n: number) => {
  const f = (v: number) => v.toLocaleString("fa-IR")
  if (n < 1024) return f(n) + " بایت"
  if (n < 1024 * 1024) return f(Math.round(n / 1024)) + " کیلوبایت"
  return f(Math.round((n / (1024 * 1024)) * 10) / 10) + " مگابایت"
}
