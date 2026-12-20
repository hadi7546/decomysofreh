"use client"

import { useEffect, useRef } from "react"
import { animateLegs, CatArt } from "./cat-art"
import styles from "./walking-cat.module.css"

export function WalkingCat({ label }: { label: string }) {
  const ref = useRef<HTMLButtonElement>(null)
  const restUntil = useRef(0)

  useEffect(() => {
    const cat = ref.current!
    const reduced = matchMedia("(prefers-reduced-motion: reduce)")
    const legs = cat.querySelectorAll<SVGGElement>("[data-leg]")
    let cycle = 0, stride = 0
    function gait(distance: number, dt: number) {
      if (!distance && !stride) return
      stride = distance ? Math.min(1, stride + dt * 7) : Math.max(0, stride - dt * 6)
      cycle = (cycle + distance * 240 / (size * 86)) % 1
      animateLegs(legs, cycle, stride)
    }

    let width = 0, height = 0, size = 0
    let x = 0, y = 0, targetX = 0, targetY = 0
    let frame = 0, last = 0, followUntil = 0, wanderAt = 0

    function resize() {
      size = cat.offsetWidth
      width = Math.max(0, innerWidth - size - 20)
      height = Math.max(0, innerHeight - cat.offsetHeight - (innerWidth < 1024 ? 160 : 90))
      x = targetX = width * 0.12
      y = targetY = height * 0.88
      cat.style.translate = x + "px " + y + "px"
      cat.dataset.walk = "false"
      gait(0, 1)
      cancelAnimationFrame(frame)
      if (!reduced.matches) frame = requestAnimationFrame(move)
    }

    function follow(e: PointerEvent) {
      if (e.pointerType !== "mouse" || e.buttons || cat.contains(e.target as Node)) return
      targetX = Math.max(0, Math.min(width, e.clientX - 10 - size / 2))
      targetY = Math.max(0, Math.min(height, e.clientY - 54 - cat.offsetHeight / 2))
      followUntil = performance.now() + 2600
      wanderAt = followUntil
    }

    function move(now: number) {
      frame = requestAnimationFrame(move)
      const dt = Math.min(50, now - last) / 1000
      last = now
      if (now < restUntil.current || cat.matches(":focus-visible")) {
        gait(0, dt)
        cat.dataset.walk = "false"
        return
      }
      const following = now < followUntil
      if (now >= wanderAt) {
        targetX = Math.random() * width
        targetY = Math.random() * height
        wanderAt = now + 4500 + Math.random() * 3500
      }
      const dx = targetX - x, dy = targetY - y
      const distance = Math.hypot(dx, dy)
      const gap = following ? size * 0.84 : 1
      if (distance <= gap + 0.5) {
        gait(0, dt)
        cat.dataset.walk = "false"
        return
      }
      cat.dataset.walk = "true"
      if (Math.abs(dx) > 5) cat.dataset.right = String(dx > 0)
      const step = Math.min(distance - gap, dt * (following ? size * 1.14 : size * .53))
      gait(step, dt)
      x += dx * step / distance
      y += dy * step / distance
      cat.style.translate = x + "px " + y + "px"
    }

    resize()
    window.addEventListener("resize", resize)
    reduced.addEventListener("change", resize)
    window.addEventListener("pointermove", follow)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", resize)
      reduced.removeEventListener("change", resize)
      window.removeEventListener("pointermove", follow)
    }
  }, [])

  function pet() {
    const cat = ref.current!
    restUntil.current = performance.now() + 1400
    cat.dataset.walk = "false"
    cat.dataset.pet = "true"
    for (const animation of cat.getAnimations({ subtree: true })) animation.currentTime = 0
  }

  return (
    <button ref={ref} type="button" className={styles.cat} aria-label={label}
      onPointerDown={pet} onClick={(event) => { if (!event.detail) pet() }}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget.lastElementChild) delete event.currentTarget.dataset.pet
      }}>
      <CatArt />
      <span aria-hidden="true">♥</span>
    </button>
  )
}
