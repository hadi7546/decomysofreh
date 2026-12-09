export const CARPETS = {
  toranj: "ترنج‌دار",
  kashan: "کاشان",
  qashqai: "قشقایی",
  termeh: "ترمه",
  gelim: "گلیم",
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

export type PublicItem = { id: string; kind: ItemKind; x: number; y: number; guest: string }
export type Sofreh = { id: string; name: string; design: CarpetKey | "upload"; image: string | null; pubKey: string | null }
