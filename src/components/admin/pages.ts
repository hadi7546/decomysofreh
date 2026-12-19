import {
  Activity, ChartNoAxesCombined, Gift, HandCoins, Images, Layers,
  LayoutDashboard, Mail, Network, Settings, Shapes,
  Stethoscope, Users, WalletCards, type LucideIcon,
} from "lucide-react"

export const pages = {
  summary: ["داشبورد", LayoutDashboard],
  activity: ["فعالیت‌ها", Activity],
  traffic: ["آمار بازدید", ChartNoAxesCombined],
  referrals: ["ارجاع‌ها", Network],
  contacts: ["پیام‌ها", Mail],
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
export type AdminPageKey = Destination | "contact"

export const groups: [string, Destination[]][] = [
  ["گزارش‌ها", ["summary", "activity", "traffic", "referrals", "diagnostics"]],
  ["مدیریت", ["contacts", "sofrehs", "users", "gallery", "items"]],
  ["امور مالی", ["paid", "donations", "gifts"]],
]
export const shortcuts: Destination[] = ["summary", "contacts", "sofrehs", "paid"]

export function pageTitle(key: AdminPageKey) {
  return key === "contact" ? "گفتگو" : pages[key][0]
}

export function segment(key: AdminPageKey) {
  return key === "summary" ? "" : key === "contact" ? "contacts" : key
}

export function dataEndpoint(key: AdminPageKey) {
  switch (key) {
    case "summary":
    case "activity":
    case "sofrehs":
    case "gallery":
    case "contacts":
    case "settings":
      return key
  }
}
