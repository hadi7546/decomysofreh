import {
  Activity, ChartNoAxesCombined, Gift, HandCoins, Images, Layers,
  LayoutDashboard, Mail, Network, Settings, Shapes, ShoppingBag,
  Stethoscope, Users, WalletCards, type LucideIcon,
} from "lucide-react"

export const pages = {
  summary: ["داشبورد", LayoutDashboard],
  activity: ["فعالیت‌ها", Activity],
  traffic: ["آمار بازدید", ChartNoAxesCombined],
  referrals: ["ارجاع‌ها", Network],
  contacts: ["پیام‌ها", Mail],
  orders: ["سفارش‌ها", ShoppingBag],
  sofrehs: ["سفره‌ها", Layers],
  users: ["کاربران", Users],
  gallery: ["گالری", Images],
  items: ["چیدنی‌ها", Shapes],
  paid: ["پرداخت‌ها", WalletCards],
  donations: ["دونیت‌ها", HandCoins],
  gifts: ["هدیه‌ها", Gift],
  diagnostics: ["تشخیص اتصال", Stethoscope],
  settings: ["تنظیمات", Settings],
} satisfies Record<string, [string, LucideIcon]>

export type Destination = keyof typeof pages
export type AdminPageKey = Destination | "contact" | "order"

export const groups: [string, Destination[]][] = [
  ["گزارش‌ها", ["summary", "activity", "traffic", "referrals", "diagnostics"]],
  ["مدیریت", ["contacts", "sofrehs", "users", "gallery", "items"]],
  ["امور مالی", ["orders", "paid", "donations", "gifts"]],
]
export const shortcuts: Destination[] = ["summary", "contacts", "sofrehs", "paid"]

export function pageTitle(key: AdminPageKey) {
  return key === "contact" ? "گفتگو" : key === "order" ? "سفارش" : pages[key][0]
}

export function segment(key: AdminPageKey) {
  return key === "summary" ? "" : key === "contact" ? "contacts" : key === "order" ? "orders" : key
}

export function dataEndpoint(key: AdminPageKey) {
  switch (key) {
    case "summary":
    case "activity":
    case "sofrehs":
    case "gallery":
    case "contacts":
    case "orders":
    case "settings":
      return key
  }
}
