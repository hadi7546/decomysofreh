// Site font choices, admin-selectable. All SIL OFL 1.1, self-hosted in
// public/fonts (licenses alongside). Vazirmatn is the default.
export const SITE_FONTS = [
  { key: "vazirmatn", name: "وزیرمتن", family: "var(--font-vazir)", note: "پیش‌فرض سایت، خوانا و کامل" },
  { key: "sahel", name: "ساحل", family: "Sahel", note: "مدرن و کمی جمع‌وجور" },
  { key: "shabnam", name: "شبنم", family: "Shabnam", note: "نرم و گرد، دوستانه" },
  { key: "samim", name: "صمیم", family: "Samim", note: "کلاسیک و نزدیک به چاپ" },
  { key: "gandom", name: "گندم", family: "Gandom", note: "گرم و صمیمی" },
  { key: "parastoo", name: "پرستو", family: "Parastoo", note: "نسخ‌مانند و شاعرانه" },
  { key: "estedad", name: "استعداد", family: "Estedad", note: "مدرن و شیک" },
  { key: "mikhak", name: "میخک", family: "Mikhak", note: "نیمه‌دست‌نویس و بازیگوش" },
] as const

export type SiteFontKey = (typeof SITE_FONTS)[number]["key"]

export function isSiteFontKey(v: unknown): v is SiteFontKey {
  return typeof v === "string" && SITE_FONTS.some((f) => f.key === v)
}
