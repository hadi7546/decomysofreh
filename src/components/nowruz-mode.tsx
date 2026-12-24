"use client"

import { useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"

import { isNowruz, NOWRUZ_FROM, NOWRUZ_UNTIL, springPalette, TAHVIL } from "@/lib/nowruz"

const HOUR = 3600000

export function NowruzMode() {
  const lens = useRef<HTMLDivElement>(null)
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
    const node = lens.current
    if (!active || !node) return
    let idle: ReturnType<typeof setTimeout>
    const hide = () => { node.removeAttribute("data-moving") }
    const follow = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return
      node.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0) translate(-50%, -50%)`
      node.setAttribute("data-moving", "")
      clearTimeout(idle)
      idle = setTimeout(hide, 700)
    }
    window.addEventListener("pointermove", follow, { passive: true })
    document.documentElement.addEventListener("pointerleave", hide)
    window.addEventListener("blur", hide)
    return () => {
      clearTimeout(idle)
      window.removeEventListener("pointermove", follow)
      document.documentElement.removeEventListener("pointerleave", hide)
      window.removeEventListener("blur", hide)
    }
  }, [active])

  if (!active) return null
  return (
    <>
      <svg aria-hidden="true" width="0" height="0" className="absolute">
        <defs>
          {/* Map Yalda's primary, gold, foreground and background to their Nowruz equivalents in sRGB. */}
          <filter id="spring-palette" colorInterpolationFilters="sRGB">
            <feColorMatrix type="matrix" values="
              -.092 1.245 -.165 0 .008
               .338  .776 -.178 0 .068
               .185  .284  .443 0 .071
                  0     0     0 1 0" />
          </filter>
        </defs>
      </svg>
      <div ref={lens} aria-hidden="true" className="spring-lens" />
    </>
  )
}
