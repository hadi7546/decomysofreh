"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"

import { isNowruz, NOWRUZ_FROM, NOWRUZ_UNTIL } from "@/lib/nowruz"

// Flips html[data-nowruz] at the gate moments, home page only (Hadi:
// «فقط صفحه اصلی»); globals.css carries the soft green palette under
// that attribute. Before the gate, and on every other page, nothing is
// set, so the site stays pixel-identical to the Yalda theme.
export function NowruzMode() {
  const pathname = usePathname()
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const apply = () => {
      const now = Date.now()
      const on = pathname === "/" && isNowruz(now)
      if (on) document.documentElement.dataset.nowruz = "1"
      else delete document.documentElement.dataset.nowruz
      const meta = document.querySelector('meta[name="theme-color"]')
      if (meta) meta.setAttribute("content", on ? "#101a12" : "#0d0a08")
      const next = now < NOWRUZ_FROM ? NOWRUZ_FROM : now < NOWRUZ_UNTIL ? NOWRUZ_UNTIL : null
      if (next) timer = setTimeout(apply, Math.min(next - now + 50, 2_147_483_647))
    }
    apply()
    return () => clearTimeout(timer)
  }, [pathname])
  return null
}
