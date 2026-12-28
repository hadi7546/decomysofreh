"use client"

import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"

import { isNowruz, NOWRUZ_FROM, NOWRUZ_UNTIL, springPalette, TAHVIL } from "@/lib/nowruz"

const HOUR = 3600000

export function NowruzMode() {
  const pathname = usePathname()
  const [active, setActive] = useState(false)
  useEffect(() => {
    const root = document.documentElement
    let timer: ReturnType<typeof setTimeout>
    const apply = () => {
      clearTimeout(timer)
      const now = Date.now()
      const on = isNowruz(now)
      setActive(on)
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

  useEffect(() => {
    if (!active) return
    const root = document.documentElement
    const motion = matchMedia("(any-hover: hover) and (prefers-reduced-motion: no-preference)")
    let frame = 0
    let idle: ReturnType<typeof setTimeout>
    let x = 0, y = 0
    const hide = () => {
      clearTimeout(idle)
      cancelAnimationFrame(frame)
      frame = 0
      root.removeAttribute("data-lens")
    }
    const paint = () => {
      frame = 0
      const board = document.querySelector<HTMLElement>(".lens-spring")
      const bounds = board?.getBoundingClientRect()
      if (board && bounds) {
        board.style.setProperty("--board-focus", `${x - bounds.left}px ${y - bounds.top}px`)
      }
      root.style.setProperty("--lens-focus", `${x}px ${y}px`)
      root.setAttribute("data-lens", "")
      clearTimeout(idle)
      idle = setTimeout(hide, 900)
    }
    const follow = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !motion.matches || root.hasAttribute("data-admin") ||
          document.querySelector(".spring-preview, [role=dialog]")) return hide()
      x = event.clientX
      y = event.clientY
      if (!frame) frame = requestAnimationFrame(paint)
    }
    window.addEventListener("pointermove", follow, { passive: true })
    window.addEventListener("pointerdown", hide)
    window.addEventListener("scroll", hide)
    window.addEventListener("blur", hide)
    root.addEventListener("pointerleave", hide)
    motion.addEventListener("change", hide)
    return () => {
      hide()
      root.style.removeProperty("--lens-focus")
      window.removeEventListener("pointermove", follow)
      window.removeEventListener("pointerdown", hide)
      window.removeEventListener("scroll", hide)
      window.removeEventListener("blur", hide)
      root.removeEventListener("pointerleave", hide)
      motion.removeEventListener("change", hide)
    }
  }, [active, pathname])

  return null
}
