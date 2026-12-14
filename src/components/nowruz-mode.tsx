"use client"

import { useEffect } from "react"

import { isNowruz, NOWRUZ_FROM, NOWRUZ_UNTIL } from "@/lib/nowruz"

// Flips html[data-nowruz] at the gate moments; globals.css carries the
// soft green palette under that attribute. Before the gate nothing is
// set, so the live site is pixel-identical to the Yalda theme.
export function NowruzMode() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const apply = () => {
      const now = Date.now()
      const on = isNowruz(now)
      if (on) document.documentElement.dataset.nowruz = "1"
      else delete document.documentElement.dataset.nowruz
      const meta = document.querySelector('meta[name="theme-color"]')
      if (meta) meta.setAttribute("content", on ? "#101a12" : "#0d0a08")
      const next = now < NOWRUZ_FROM ? NOWRUZ_FROM : now < NOWRUZ_UNTIL ? NOWRUZ_UNTIL : null
      if (next) timer = setTimeout(apply, Math.min(next - now + 50, 2_147_483_647))
    }
    apply()
    return () => clearTimeout(timer)
  }, [])
  return null
}
