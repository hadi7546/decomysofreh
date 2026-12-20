"use client"

import { useEffect, useRef, useState, type PointerEvent } from "react"
import { animate, cancelFrame, frame, type MotionValue, useMotionValue, useSpring, useTransform } from "motion/react"
import { CatArt, HAPPY_EYES, SLEEPING_EYES, type CatVariant } from "./cat-art"
import type { CatPosition } from "@/lib/catalog"
import styles from "./walking-cat.module.css"

// All pivots are in the artwork's 64-unit viewBox.
function joint(transform: MotionValue<string>, x: number, y: number) {
  return { transform, transformBox: "view-box" as const, originX: `${x}px`, originY: `${y}px` }
}

function usePaw(knead: MotionValue<number>, weight: MotionValue<number>, breath: MotionValue<number>, side: number) {
  return joint(useTransform(() => {
    const press = side * knead.get()
    const sink = Math.max(0, press)
    const lift = Math.max(0, -press)
    const reach = weight.get() + sink
    return `translate(${-.8 * reach}px, ${sink - 1.6 * lift - .22 * breath.get()}px) rotate(${side * lift * 6}deg) scale(${1 + .14 * sink}, ${1 - .19 * sink})`
  }), 0, 0)
}

// A brief ear flick every ~11s; offset keeps the two ears out of sync.
function earFlick(t: number, offset: number) {
  const phase = ((t + offset) % 11) / 11
  return phase < .045 ? Math.sin(Math.PI * phase / .045) : 0
}

function useCatRig(held: boolean, motionPaused: boolean) {
  const pressure = useMotionValue(0)
  const time = useMotionValue(0)
  const idle = useMotionValue(0)
  const aim = useSpring(0, { stiffness: 130, damping: 21 })
  const ears = useSpring(pressure, { stiffness: 290, damping: 18 })
  const weight = useSpring(pressure, { stiffness: 90, damping: 15 })
  const swing = useSpring(pressure, { stiffness: 115, damping: 7 })

  // Idle clock: drives breathing and the micro-movements. It stops when
  // the tab is hidden or the user prefers reduced motion.
  useEffect(() => {
    idle.set(motionPaused ? 0 : 1)
    if (motionPaused) return
    const tick = ({ delta }: { delta: number }) => time.set(time.get() + delta / 1000)
    frame.update(tick, true)
    return () => cancelFrame(tick)
  }, [motionPaused, idle, time])

  useEffect(() => {
    if (motionPaused) {
      pressure.jump(0)
      ears.jump(0)
      weight.jump(0)
      swing.jump(0)
      aim.jump(0)
      return
    }
    if (!held) {
      if (pressure.get() === 0) return
      // Carry a short tap into a small nuzzle even if it ended before the first frame.
      const velocity = Math.max(pressure.getVelocity(), 9 * (1 - pressure.get()))
      const settle = animate(pressure, 0, { type: "spring", stiffness: 42, damping: 13, velocity })
      return () => settle.stop()
    }

    if (pressure.get() === 0) pressure.set(.01)
    const lean = animate(pressure, 1, { type: "spring", stiffness: 180, damping: 22 })
    return () => lean.stop()
  }, [held, motionPaused, pressure, time, aim, ears, weight, swing])

  const rub = useTransform(time, t => Math.sin(3.4 * t + .4 * Math.sin(1.7 * t)))
  const purr = useTransform(time, t => .13 * Math.sin(106 * t) * (.75 + .25 * Math.cos(4 * t)))
  const knead = useTransform(() => {
    const t = time.get()
    return weight.get() * Math.sin(4.8 * t + .38 * Math.sin(2.1 * t))
  })
  // Breathing: ~4.3s cycle, inhale a touch quicker than the exhale.
  // Fades out as the press takes over so petting keeps its own motion.
  const idleAmt = useTransform(() => idle.get() * (1 - Math.min(1, pressure.get())))
  const breath = useTransform(() => {
    const wave = Math.sin(1.45 * time.get() - Math.PI / 2)
    const shaped = wave >= 0 ? wave ** .75 : -((-wave) ** 1.25)
    return idleAmt.get() * (shaped + 1) / 2
  })
  const head = useTransform(() => {
    const lift = pressure.get()
    const x = lift * (aim.get() + 1.1 * rub.get() + purr.get())
    const y = 8 - lift * (6.8 + .7 * rub.get() - purr.get()) - .45 * breath.get()
    const tilt = -7 + lift * (9 + 3 * rub.get() + aim.get()) + .7 * breath.get()
    return `translate(${x}px, ${y}px) rotate(${tilt}deg)`
  })
  const body = useTransform(() => {
    const sink = weight.get() * (.08 + .009 * Math.cos(3.1 * time.get()))
    const b = breath.get()
    return `scale(${1 + sink * .55 - .011 * b}, ${1 - sink + .02 * b})`
  })
  const tail = useTransform(() => {
    const t = time.get()
    const thump = (.5 - .5 * Math.cos(2.7 * t + .5 * Math.sin(1.3 * t))) ** 2
    const sway = idleAmt.get() * (2.6 * Math.sin(.9 * t) + 1.2 * breath.get())
    return `rotate(${weight.get() * (12 * thump - 2) + sway}deg)`
  })
  const eyes = useTransform(pressure, [0, .5], [SLEEPING_EYES, HAPPY_EYES])

  return {
    aim,
    pressure,
    head: joint(head, 25, 24),
    body: joint(body, 34, 59),
    tail: joint(tail, 56, 44),
    leftEar: joint(useTransform(() => `rotate(${ears.get() * (-19 + 2 * rub.get()) + idleAmt.get() * (-1.6 * breath.get() - 7 * earFlick(time.get(), 0))}deg)`), 14, 18),
    rightEar: joint(useTransform(() => `rotate(${ears.get() * (17 + 3 * rub.get()) + idleAmt.get() * (1.6 * breath.get() + 7 * earFlick(time.get(), 5.3))}deg)`), 38, 18),
    bell: joint(useTransform(() => `rotate(${35 * (swing.get() - pressure.get()) - 5 * knead.get() + 2 * breath.get()}deg)`), 24, 39),
    shadow: { ...joint(useTransform(() => `scale(${1 - .03 * breath.get()}, 1)`), 34, 59), opacity: useTransform(breath, [0, 1], [.24, .2]) },
    leftPaw: usePaw(knead, weight, breath, 1),
    rightPaw: usePaw(knead, weight, breath, -1),
    eyes: motionPaused && held ? HAPPY_EYES : eyes,
  }
}

export type CatRig = ReturnType<typeof useCatRig>

// Press-and-hold pets the cat; moving past this many px turns the press
// into a drag so guests can park the cat anywhere in the viewport.
const DRAG_THRESHOLD = 8

type DragState = {
  pointerId: number
  startX: number
  startY: number
  left: number
  top: number
  width: number
  height: number
  active: boolean
}

function clampToViewport(left: number, top: number, width: number, height: number) {
  return {
    left: Math.max(0, Math.min(left, Math.max(0, window.innerWidth - width))),
    top: Math.max(0, Math.min(top, Math.max(0, window.innerHeight - height))),
  }
}

export function WalkingCat({ label, variant, position = "top-left", movable = true, point }: { label: string; variant?: CatVariant; position?: CatPosition; movable?: boolean; point?: { x: number; y: number } | null }) {
  const [storedVariant, setStoredVariant] = useState<CatVariant>("cream")
  const [contact, setContact] = useState<number | string | null>(null)
  const [motionPaused, setMotionPaused] = useState(true)
  // Once dragged, the cat keeps an explicit viewport position instead of
  // the owner's chosen corner; null means it still sits in that corner.
  const [draggedPos, setDraggedPos] = useState<{ left: number; top: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef<DragState | null>(null)
  const catRef = useRef<HTMLButtonElement | null>(null)
  const held = contact !== null
  const rig = useCatRig(held, motionPaused)

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)")
    const release = () => {
      setContact(null)
      dragRef.current = null
      setDragging(false)
    }
    const syncMotion = () => {
      if (document.hidden) release()
      setMotionPaused(document.hidden || preference.matches)
    }
    syncMotion()
    preference.addEventListener("change", syncMotion)
    document.addEventListener("visibilitychange", syncMotion)
    window.addEventListener("blur", release)
    return () => {
      preference.removeEventListener("change", syncMotion)
      document.removeEventListener("visibilitychange", syncMotion)
      window.removeEventListener("blur", release)
    }
  }, [])

  useEffect(() => {
    const v = localStorage.getItem("yalda-cat-variant")
    if (v === "cream" || v === "black" || v === "garfield") setStoredVariant(v)
  }, [])

  useEffect(() => { if (!movable) setDraggedPos(null) }, [movable])

  // Keep a dragged cat inside the viewport when the window shrinks/rotates.
  const hasDragged = draggedPos !== null
  useEffect(() => {
    if (!hasDragged) return
    const clamp = () => {
      const rect = catRef.current?.getBoundingClientRect()
      if (!rect) return
      setDraggedPos(prev => prev ? clampToViewport(prev.left, prev.top, rect.width, rect.height) : prev)
    }
    window.addEventListener("resize", clamp)
    return () => window.removeEventListener("resize", clamp)
  }, [hasDragged])

  function followHand(e: PointerEvent<HTMLButtonElement>) {
    if (motionPaused) return
    const { left, width } = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - left) / width
    rig.aim.set(Math.max(-1.5, Math.min(3, (x - .39) * 8)))
  }

  function releasePointer(e: PointerEvent<HTMLButtonElement>) {
    if (contact === e.pointerId) setContact(null)
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null
      setDragging(false)
    }
  }

  function movePointer(e: PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    if (!movable) {
      // Fixed by the owner: pressing still pets, dragging does nothing.
      if (contact === e.pointerId) followHand(e)
      return
    }
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    if (!drag.active) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) {
        // Still a press: keep petting, head follows the hand.
        if (contact === e.pointerId) followHand(e)
        return
      }
      // Past the threshold it is a drag, not a pet: end the petting
      // animation and carry the cat instead.
      drag.active = true
      setDragging(true)
      setContact(null)
    }
    e.preventDefault()
    setDraggedPos(clampToViewport(drag.left + dx, drag.top + dy, drag.width, drag.height))
  }

  return (
    <button type="button" ref={catRef} className={styles.cat} data-position={position} data-dragging={dragging} data-movable={movable} aria-label={label}
      style={draggedPos
        ? { left: draggedPos.left, top: draggedPos.top, right: "auto", bottom: "auto", transform: "none" }
        : point
          ? { left: point.x + "vw", top: point.y + "dvh", right: "auto", bottom: "auto", transform: "translate(-50%, -50%)" }
          : undefined}
      onPointerDown={e => {
        if (held || dragging || e.button !== 0 || !e.isPrimary) return
        e.currentTarget.setPointerCapture(e.pointerId)
        const rect = e.currentTarget.getBoundingClientRect()
        dragRef.current = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
          active: false,
        }
        setContact(e.pointerId)
        followHand(e)
      }}
      onPointerMove={movePointer}
      onPointerUp={releasePointer}
      onPointerCancel={releasePointer}
      onLostPointerCapture={releasePointer}
      onDragStart={e => e.preventDefault()}
      onContextMenu={e => e.preventDefault()}
      onBlur={() => setContact(null)}
      onKeyDown={e => {
        if (e.key !== " " && e.key !== "Enter") return
        e.preventDefault()
        if (!held && !e.repeat) {
          rig.aim.set(0)
          setContact(e.key)
        }
      }}
      onKeyUp={e => { if (contact === e.key) setContact(null) }}>
      <span className={styles.body} data-paused={held || motionPaused}>
        <CatArt rig={rig} variant={variant ?? storedVariant} />
      </span>
    </button>
  )
}
