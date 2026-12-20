"use client"

import { useEffect, useRef } from "react"
import { CatArt } from "./cat-art"
import { clamp, ease, kittenRig } from "./kitten-rig"
import styles from "./walking-cat.module.css"

export function WalkingCat({ label }: { label: string }) {
  const ref = useRef<HTMLButtonElement>(null)
  const pet = useRef<() => void>(() => {})

  useEffect(() => {
    const cat = ref.current!
    const canvas = cat.querySelector("canvas")!
    const reduced = matchMedia("(prefers-reduced-motion: reduce)")
    let render: ReturnType<typeof kittenRig> | undefined
    let disposed = false
    let width = 0, height = 0, size = 0
    let x = 0, y = 0, targetX = 0, targetY = 0
    let frame = 0, last = 0, followUntil = 0, wanderAt = 0
    let speed = 0, yaw = Math.PI / 2, gaze = 1, crouch = 0
    let petAt = -Infinity, petTimer = 0

    function resize() {
      size = cat.offsetWidth
      const w = Math.max(0, innerWidth - size - 20)
      const h = Math.max(0, innerHeight - cat.offsetHeight - (innerWidth < 1024 ? 160 : 90))
      x = targetX = w * (width ? x / width : .12)
      y = targetY = h * (height ? y / height : .83)
      width = w
      height = h
      speed = 0
      cat.style.translate = x + "px " + y + "px"
      wanderAt = 0
      cancelAnimationFrame(frame)
      move(performance.now())
    }

    function follow(e: PointerEvent) {
      if (reduced.matches || e.pointerType !== "mouse" || e.buttons || cat.contains(e.target as Node)) return
      const dx = e.clientX - 10 - size / 2 - x
      if (Math.abs(dx) < size * .5) return
      targetX = clamp(x + dx - Math.sign(dx) * size * .45, width)
      const dy = e.clientY - 54 - cat.offsetHeight / 2 - y
      const reach = Math.abs(targetX - x) * .32
      targetY = clamp(y + Math.max(-reach, Math.min(reach, dy)), height)
      followUntil = performance.now() + 2600
      wanderAt = followUntil
    }

    pet.current = () => {
      petAt = performance.now()
      speed = 0
      targetX = x
      targetY = y
      followUntil = 0
      wanderAt = petAt + 3300
      cat.dataset.pet = "true"
      if (reduced.matches) move(petAt)
      window.clearTimeout(petTimer)
      petTimer = window.setTimeout(() => {
        delete cat.dataset.pet
        if (reduced.matches) move(performance.now())
      }, 2600)
    }

    function move(now: number) {
      const still = reduced.matches
      if (!still && render) frame = requestAnimationFrame(move)
      const dt = Math.max(.001, Math.min(.05, (now - last) / 1000))
      last = now
      const elapsed = Math.max(0, now - petAt)
      const petting = elapsed < 2600
      // Approach the resting pose continuously, including on repeated strokes.
      const down = elapsed < 1900
      crouch = still ? Number(petting) : clamp(crouch + dt * (down ? 1.45 : -1.55))
      const stroke = !still && elapsed < 800 ? Math.sin(elapsed / 120) * (1 - elapsed / 800) : 0
      const paused = still || petting || cat.matches(":focus-visible")
      if (!paused && now >= wanderAt) {
        const sign = x < width * .4 ? 1 : x > width * .6 ? -1 : Math.sign(yaw) || 1
        targetX = clamp(x + sign * size * (1.3 + Math.random() * 1.8), width)
        targetY = clamp(y + (Math.random() - .5) * Math.abs(targetX - x) * .44, height)
        wanderAt = Infinity
      }
      const dx = targetX - x, dy = targetY - y
      const distance = Math.hypot(dx, dy)
      const walking = !paused && !!render && distance > .5
      const heading = walking && Math.abs(dx) > .5 ? Math.sign(dx) * Math.PI / 2 : yaw
      // The head leads the turn. Pivot on the paws before accelerating away.
      const look = Math.sin(yaw + clamp(Math.abs(heading - yaw), .36) * Math.sign(heading - yaw))
        * (!walking && now < followUntil ? .57 : 1)
      gaze += (look - gaze) * (1 - Math.exp(-dt * 8))
      yaw += Math.sign(heading - yaw) * Math.min(Math.abs(heading - yaw), dt * 5.5)
      if (cat.dataset.right !== String(yaw > 0)) cat.dataset.right = String(yaw > 0)
      if (walking && Math.abs(heading - yaw) < .44) {
        const acceleration = size * 3.8
        const cruise = size * (now < followUntil ? 1.04 : .7)
        speed = Math.min(speed + acceleration * dt, cruise, Math.sqrt(2 * acceleration * distance))
        const step = Math.min(distance, dt * speed)
        x += dx * step / distance
        y += dy * step / distance
      } else {
        speed = 0
        if (!walking && wanderAt === Infinity) wanderAt = now + 1100 + Math.random() * 2100
      }
      if (walking) cat.style.translate = x + "px " + y + "px"
      render?.({ x, y, size, yaw, gaze, crouch: ease(crouch), stroke, time: now / 1000, dt, still })
    }

    const images = ["walk", "rest"].map(name => {
      const img = new Image()
      img.src = "/kitten-" + name + ".webp"
      return img
    })
    Promise.all(images.map(img => img.decode())).then(() => {
      if (disposed || !canvas.getContext("2d")) return
      render = kittenRig(canvas, images[0], images[1])
      resize()
      cat.dataset.ready = "true"
    }).catch(() => { /* Keep the static portrait if a texture is unavailable. */ })

    resize()
    window.addEventListener("resize", resize)
    reduced.addEventListener("change", resize)
    window.addEventListener("pointermove", follow)
    return () => {
      disposed = true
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
      <canvas width={512} height={342} aria-hidden="true" />
      <span className={styles.heart} aria-hidden="true">♥</span>
    </button>
  )
}
