// Site font choices, admin-selectable. Free licensed (mostly SIL OFL 1.1;
// Tanha and Nahid Bitstream Vera + Apache-2.0), self-hosted in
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
  { key: "tanha", name: "تنها", family: "Tanha", note: "ساده و خوانا، از راستی‌کردار" },
  { key: "arad", name: "آراد", family: "Arad", note: "مدرن و تمیز، وزن‌های زیاد" },
  { key: "behdad", name: "بهداد", family: "Behdad", note: "نسخ نرم و کتابی" },
  { key: "sepehr", name: "سپهر", family: "Sepehr", note: "هندسی و مرتب" },
  { key: "sorena", name: "سورنا", family: "Sorena", note: "پیکسلی و بازیگوش" },
  { key: "ganjnameh", name: "گنجنامه", family: "Ganjnameh", note: "نسخ مدرن تک‌خطی" },
  { key: "nahid", name: "ناهید", family: "Nahid", note: "کلاسیک و آرام، از راستی‌کردار" },
  { key: "rooyin", name: "رویین", family: "Rooyin", note: "پیکسلی، حال‌وهوای بازی قدیمی" },
  { key: "markazi", name: "مرکزی", family: "Markazi Text", note: "کتابی و شیک، تیتر و متن" },
  { key: "amiri", name: "امیری", family: "Amiri", note: "نسخ سنتی و باوقار" },
  { key: "lalezar", name: "لاله‌زار", family: "Lalezar", note: "نمایشی و درشت، برای تیتر" },
  { key: "nastaliq", name: "نوتو نستعلیق", family: "Noto Nastaliq Urdu", note: "نستعلیق، متن بلند باهاش سخته" },
] as const

export type SiteFontKey = (typeof SITE_FONTS)[number]["key"]

export function isSiteFontKey(v: unknown): v is SiteFontKey {
  return typeof v === "string" && SITE_FONTS.some((f) => f.key === v)
}
