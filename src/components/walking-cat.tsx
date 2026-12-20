"use client"

import { useEffect, useRef } from "react"
import { CatArt } from "./cat-art"
import styles from "./walking-cat.module.css"

// The second sheet starts with three views of a turn, then six poses
// from bending the knees to resting the chin and closing the eyes.
const turn = [0, 1, 2, 1, 0]
const settle = [3, 4, 5, 6, 7, 8]
const clamp = (v: number, max: number) => Math.max(0, Math.min(v, max))

export function WalkingCat({ label }: { label: string }) {
  const ref = useRef<HTMLButtonElement>(null)
  const pet = useRef<() => void>(() => {})

  useEffect(() => {
    const cat = ref.current!
    const reduced = matchMedia("(prefers-reduced-motion: reduce)")
    const rest = new Image()
    rest.src = "/kitten-rest.webp"
    let width = 0, height = 0, size = 0
    let x = 0, y = 0, targetX = 0, targetY = 0
    let frame = 0, last = 0, followUntil = 0, wanderAt = 0
    let speed = 0, cycle = 0, direction = 1
    let turnAt = -Infinity, petAt = -Infinity, previous = -1
    let petTimer = 0

    function pose(cell: number, resting = false) {
      const key = resting ? cell + 9 : cell
      if (key === previous) return
      previous = key
      cat.toggleAttribute("data-rest", resting)
      cat.style.setProperty("--frame", (cell % 3) * 50 + "% " + Math.floor(cell / 3) * 50 + "%")
      // Align contact points across rows of the two sheets.
      const baseline = resting ? [320, 321, 323, 313, 309, 307, 300, 300, 300][cell] : 319
      cat.style.setProperty("--ground", (319 - baseline) * 100 / 341 + "%")
    }

    function face(sign: number) {
      direction = sign
      cat.dataset.right = String(sign > 0)
    }

    function stop() {
      if (cat.dataset.walk === "false") return
      speed = cycle = 0
      cat.dataset.walk = "false"
    }

    function resize() {
      size = cat.offsetWidth
      const w = Math.max(0, innerWidth - size - 20)
      const h = Math.max(0, innerHeight - cat.offsetHeight - (innerWidth < 1024 ? 160 : 90))
      x = targetX = w * (width ? x / width : .12)
      y = targetY = h * (height ? y / height : .83)
      width = w
      height = h
      cat.style.translate = x + "px " + y + "px"
      stop()
      if (turnAt !== -Infinity) face(direction)
      turnAt = -Infinity
      wanderAt = 0
      pose(0)
      cancelAnimationFrame(frame)
      if (!reduced.matches) frame = requestAnimationFrame(move)
    }

    function follow(e: PointerEvent) {
      if (reduced.matches || e.pointerType !== "mouse" || e.buttons || cat.contains(e.target as Node)) return
      const dx = e.clientX - 10 - size / 2 - x
      if (Math.abs(dx) < size * .5) return
      targetX = clamp(x + dx - Math.sign(dx) * size * .45, width)
      const dy = e.clientY - 54 - cat.offsetHeight / 2 - y
      // Side-on steps can only cover a shallow diagonal.
      const reach = Math.abs(targetX - x) * .32
      targetY = clamp(y + Math.max(-reach, Math.min(reach, dy)), height)
      followUntil = performance.now() + 2600
      wanderAt = followUntil
    }

    pet.current = () => {
      const now = performance.now()
      // Keep the kitten settled under a second stroke.
      petAt = cat.hasAttribute("data-pet") ? now - 600 : now
      if (turnAt !== -Infinity) face(direction)
      turnAt = -Infinity
      stop()
      targetX = x
      targetY = y
      followUntil = 0
      wanderAt = now + 3300
      cat.dataset.pet = "true"
      if (reduced.matches) pose(8, true)
      window.clearTimeout(petTimer)
      petTimer = window.setTimeout(() => {
        delete cat.dataset.pet
        if (reduced.matches) pose(0)
      }, 2600)
    }

    function move(now: number) {
      frame = requestAnimationFrame(move)
      const dt = Math.min(50, now - last) / 1000
      last = now
      const elapsed = Math.max(0, now - petAt)
      if (elapsed < 2600) {
        const index = Math.floor(Math.min(elapsed / 105, (2600 - elapsed) / 85, 5))
        pose(settle[index], true)
        return
      }
      if (turnAt !== -Infinity && now - turnAt >= 240) {
        face(direction)
        if (now - turnAt >= 400) turnAt = -Infinity
      }
      if (now - turnAt < 400) {
        pose(turn[Math.floor((now - turnAt) / 80)], true)
        return
      }
      if (cat.matches(":focus-visible")) {
        stop()
        pose(0, true)
        return
      }
      if (now >= wanderAt) {
        const sign = x < width * .4 ? 1 : x > width * .6 ? -1 : direction
        targetX = clamp(x + sign * size * (1.3 + Math.random() * 1.8), width)
        targetY = clamp(y + (Math.random() - .5) * Math.abs(targetX - x) * .44, height)
        wanderAt = Infinity
      }
      const dx = targetX - x, dy = targetY - y
      const distance = Math.hypot(dx, dy)
      if (distance < 1) {
        stop()
        if (wanderAt === Infinity) wanderAt = now + 1100 + Math.random() * 2100
        pose(0, now < followUntil)
        return
      }
      if (dx * direction < -1) {
        stop()
        direction = -direction
        // Keep the original facing until the front view is reached.
        turnAt = now
        pose(0, true)
        return
      }
      if (cat.dataset.walk !== "true") cat.dataset.walk = "true"
      const acceleration = size * 3.8
      const cruise = size * (now < followUntil ? 1.04 : .7)
      speed = Math.min(speed + acceleration * dt, cruise, Math.sqrt(2 * acceleration * distance))
      const step = Math.min(distance, dt * speed)
      cycle = (cycle + step / (size * .49)) % 1
      pose(Math.floor(cycle * 8))
      x += dx * step / distance
      y += dy * step / distance
      cat.style.translate = x + "px " + y + "px"
    }

    face(1)
    resize()
    window.addEventListener("resize", resize)
    reduced.addEventListener("change", resize)
    window.addEventListener("pointermove", follow)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(petTimer)
      window.removeEventListener("resize", resize)
      reduced.removeEventListener("change", resize)
      window.removeEventListener("pointermove", follow)
    }
  }, [])

  return (
    <button ref={ref} type="button" className={styles.cat} aria-label={label}
      onPointerDown={() => pet.current()} onClick={(event) => { if (!event.detail) pet.current() }}>
      <CatArt />
      <span className={styles.heart} aria-hidden="true">♥</span>
    </button>
  )
}
