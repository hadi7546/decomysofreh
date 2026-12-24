"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"

import { isNowruz, NOWRUZ_FROM, NOWRUZ_UNTIL, springPalette, TAHVIL } from "@/lib/nowruz"

const HOUR = 3600000

export function NowruzMode() {
  const pathname = usePathname()
  useEffect(() => {
    const root = document.documentElement
    let timer: ReturnType<typeof setTimeout>
    const apply = () => {
      clearTimeout(timer)
      const now = Date.now()
      const on = isNowruz(now)
      root.toggleAttribute("data-nowruz", on)
      const hour = now - ((now - NOWRUZ_FROM) % HOUR)
      for (const [key, value] of Object.entries(springPalette(now >= TAHVIL ? TAHVIL : hour))) {
        if (on) root.style.setProperty(key, value)
        else root.style.removeProperty(key)
      }
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(document.body).backgroundColor)
      const next = now < NOWRUZ_FROM ? NOWRUZ_FROM : now < TAHVIL ? Math.min(hour + HOUR, TAHVIL) : NOWRUZ_UNTIL
      if (next > now) timer = setTimeout(apply, Math.min(next - now, 2147483647))
    }
    apply()
    document.addEventListener("visibilitychange", apply)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", apply)
    }
  }, [pathname])
  return null
}
