"use client"

import { useEffect, useRef } from "react"

// Lightweight full-page snow for a paid sofreh. Fixed canvas, capped DPR
// and flake count for phones; pauses when hidden and stays off with
// reduced motion. Pointer events pass through. Some flakes land on the
// top edge of visible buttons, settle there briefly, then fade away.
export function SnowOverlay() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    let w = 0
    let h = 0
    let raf = 0
    let running = true
    type Flake = { x: number; y: number; r: number; speed: number; sway: number; phase: number; alpha: number }
    // A settled flake keeps a reference to its button and its offset
    // along the button's top edge, so it rides along if the page
    // scrolls or the button moves, then fades out.
    type Settled = { el: Element; relX: number; r: number; alpha: number; born: number; life: number; lift: number }
    type ButtonRect = { el: Element; left: number; right: number; top: number; width: number }
    let flakes: Flake[] = []
    let settled: Settled[] = []
    let buttons: ButtonRect[] = []
    let lastButtonScan = 0

    const MAX_SETTLED = 240

    const scanButtons = (now: number) => {
      lastButtonScan = now
      const found: ButtonRect[] = []
      for (const el of document.querySelectorAll('button, [role="button"], a')) {
        // Owner section tabs stay clean: settled snow there reads as a
        // stray tick above سفره / تنظیمات.
        if (el.closest('[role="tablist"]')) continue
        const rect = el.getBoundingClientRect()
        if (rect.width < 40 || rect.height < 26) continue
        if (rect.bottom < 0 || rect.top > h || rect.right < 0 || rect.left > w) continue
        const style = getComputedStyle(el)
        if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) continue
        // Plain text links are not landing pads; pill-shaped links
        // (like the donate button) are.
        if (el.tagName === "A" && parseFloat(style.borderTopLeftRadius) < 8) continue
        found.push({ el, left: rect.left, right: rect.right, top: rect.top, width: rect.width })
      }
      buttons = found
    }

    const respawn = (f: Flake) => {
      f.y = -4
      f.x = Math.random() * w
    }

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      w = rect.width
      h = rect.height
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const count = Math.min(150, Math.max(60, Math.round((w + h) / 10)))
      flakes = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 0.8 + Math.random() * 2.2,
        speed: 18 + Math.random() * 38,
        sway: 6 + Math.random() * 16,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.35 + Math.random() * 0.55,
      }))
      settled = []
      scanButtons(performance.now())
    }

    let last = performance.now()
    const tick = (now: number) => {
      if (!running) return
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      if (now - lastButtonScan > 400) scanButtons(now)
      ctx.clearRect(0, 0, w, h)
      ctx.fillStyle = "#fff"

      for (const f of flakes) {
        const prevY = f.y
        f.y += f.speed * dt
        f.phase += dt * 1.4
        const x = f.x + Math.sin(f.phase) * f.sway * 0.35

        // Landing: the flake crossed a button's top edge this frame.
        // Only some flakes stick, so buttons get a light dusting
        // instead of a solid cap, and each button has a soft cap.
        if (settled.length < MAX_SETTLED && f.speed > 0) {
          for (const b of buttons) {
            if (prevY < b.top && f.y >= b.top && x > b.left + 3 && x < b.right - 3) {
              const onThis = settled.reduce((n, s) => n + (s.el === b.el ? 1 : 0), 0)
              if (onThis < Math.max(6, b.width / 7) && Math.random() < 0.55) {
                settled.push({
                  el: b.el,
                  relX: x - b.left,
                  r: f.r,
                  alpha: Math.min(1, f.alpha + 0.25),
                  born: now,
                  life: 2600 + Math.random() * 2800,
                  lift: Math.random() * 2.2,
                })
                respawn(f)
              }
              break
            }
          }
        }

        if (f.y > h + 4) respawn(f)
        const drawX = f.x + Math.sin(f.phase) * f.sway * 0.35
        ctx.globalAlpha = f.alpha
        ctx.beginPath()
        ctx.arc(drawX, f.y, f.r, 0, Math.PI * 2)
        ctx.fill()
      }

      // Settled snow on button tops: small soft mounds that fade in,
      // sit for a few seconds, then melt away.
      if (settled.length) {
        const rectByEl = new Map(buttons.map((b) => [b.el, b]))
        settled = settled.filter((s) => {
          const age = now - s.born
          if (age > s.life) return false
          const b = rectByEl.get(s.el)
          if (!b) return age < 600 // button moved offscreen: let it melt fast
          const fadeIn = Math.min(1, age / 180)
          const fadeOut = Math.min(1, (s.life - age) / 900)
          ctx.globalAlpha = s.alpha * fadeIn * fadeOut
          ctx.beginPath()
          ctx.ellipse(b.left + s.relX, b.top - s.lift, s.r * 2.7, Math.max(1.4, s.r * 1.05), 0, 0, Math.PI * 2)
          ctx.fill()
          return true
        })
      }

      ctx.globalAlpha = 1
      raf = requestAnimationFrame(tick)
    }

    const onVisibility = () => {
      if (document.hidden) {
        running = false
        cancelAnimationFrame(raf)
      } else if (!running) {
        running = true
        last = performance.now()
        raf = requestAnimationFrame(tick)
      }
    }

    resize()
    raf = requestAnimationFrame(tick)
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      running = false
      cancelAnimationFrame(raf)
      ro.disconnect()
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [])

  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 z-40 size-full" />
}
