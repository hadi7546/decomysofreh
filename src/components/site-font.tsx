"use client"

import { useEffect } from "react"

import { isSiteFontKey } from "@/lib/site-fonts"

// Applies the admin-chosen site font. Home and guest pages are cached
// shells, so the choice arrives from /api/config in the browser instead
// of SSR. The last choice is kept in localStorage so repeat visits do
// not flash Vazirmatn first.
export function SiteFont() {
  useEffect(() => {
    const apply = (key: unknown) => {
      if (!isSiteFontKey(key)) return
      if (key === "vazirmatn") delete document.documentElement.dataset.font
      else document.documentElement.dataset.font = key
      try {
        localStorage.setItem("site-font", key)
      } catch {}
    }
    try {
      apply(localStorage.getItem("site-font"))
    } catch {}
    fetch("/api/config", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => apply(d?.siteFont))
      .catch(() => {})
  }, [])
  return null
}
