export const CARPETS = {
  toranj: "ترنج‌دار",
  kashan: "کاشان",
  qashqai: "قشقایی",
  termeh: "ترمه",
  gelim: "گلیم",
  lori: "لری",
  balochi: "بلوچی",
  golvani: "گلوانی",
} as const

export const ITEMS = {
  watermelon: "قاچ هندونه",
  pomegranate: "انار",
  ajil: "آجیل",
  persimmon: "خرمالو",
  candle: "شمع و شمعدون",
  tea: "چای و سماور",
  divan: "دیوان حافظ",
  shirini: "شیرینی",
  basloogh: "باسلوق",
  masghati: "مسقطی",
  pumpkin: "کدو حلوایی پخته",
  termeh: "پارچه ترمه",
} as const

export type CarpetKey = keyof typeof CARPETS
export type ItemKind = keyof typeof ITEMS

export const LIMITS = { name: 40, message: 500 }

export type PublicItem = { id: string; kind: ItemKind; x: number; y: number; guest: string; fileName?: string; fileSize?: number }
export type Sofreh = { id: string; name: string; design: CarpetKey | "upload"; image: string | null; pubKey: string | null }

// CSS variable overrides that theme a sofreh page after its design
// (computed server-side in src/lib/theme.ts, applied to the page container)
export type ThemeVars = Record<string, string>

// Persian human file size; n is bytes
export const humanSize = (n: number) => {
  const f = (v: number) => v.toLocaleString("fa-IR")
  if (n < 1024) return f(n) + " بایت"
  if (n < 1024 * 1024) return f(Math.round(n / 1024)) + " کیلوبایت"
  return f(Math.round((n / (1024 * 1024)) * 10) / 10) + " مگابایت"
}
