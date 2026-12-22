// Client-side search over already-decrypted owner messages. Letter
// text never leaves the owner's device; this only normalizes and
// matches strings that are already in the browser.

// Persian/Arabic letter variants, diacritics and ZWNJ should not
// stop a match: «مي‌خواهم» and «میخواهم» are the same search.
export function normalizeSearchText(s: string): string {
  return s
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ة/g, "ه")
    .replace(/[ؤ]/g, "و")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/[ً-ٰٟ]/g, "")
    .replace(/ـ/g, "")
    .replace(/[\u200c\u200d]/g, "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

export function matchesSearch(query: string, ...fields: (string | null | undefined)[]): boolean {
  const q = normalizeSearchText(query)
  if (!q) return true
  const hay = normalizeSearchText(fields.filter(Boolean).join("\n"))
  if (hay.includes(q)) return true
  // Space-insensitive too, so «می خواهم» finds «می‌خواهم».
  return hay.replace(/ /g, "").includes(q.replace(/ /g, ""))
}
