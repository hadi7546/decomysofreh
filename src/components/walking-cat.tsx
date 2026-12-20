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

function usePaw(knead: MotionValue<number>, weight: MotionValue<number>, side: number) {
  return joint(useTransform(() => {
    const press = side * knead.get()
    const sink = Math.max(0, press)
    const lift = Math.max(0, -press)
    const reach = weight.get() + sink
    return `translate(${-.8 * reach}px, ${sink - 1.6 * lift}px) rotate(${side * lift * 6}deg) scale(${1 + .14 * sink}, ${1 - .19 * sink})`
  }), 0, 0)
}

function useCatRig(held: boolean, motionPaused: boolean) {
  const pressure = useMotionValue(0)
  const time = useMotionValue(0)
  const aim = useSpring(0, { stiffness: 130, damping: 21 })
  const ears = useSpring(pressure, { stiffness: 290, damping: 18 })
  const weight = useSpring(pressure, { stiffness: 90, damping: 15 })
  const swing = useSpring(pressure, { stiffness: 115, damping: 7 })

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

    // Keep the phase across strokes so a new press can interrupt the settle.
    const tick = ({ delta }: { delta: number }) => time.set(time.get() + delta / 1000)
    frame.update(tick, true)
    if (pressure.get() === 0) pressure.set(.01)
    const lean = animate(pressure, 1, { type: "spring", stiffness: 180, damping: 22 })
    return () => {
      cancelFrame(tick)
      lean.stop()
    }
  }, [held, motionPaused, pressure, time, aim, ears, weight, swing])

  const rub = useTransform(time, t => Math.sin(3.4 * t + .4 * Math.sin(1.7 * t)))
  const purr = useTransform(time, t => .13 * Math.sin(106 * t) * (.75 + .25 * Math.cos(4 * t)))
  const knead = useTransform(() => {
    const t = time.get()
    return weight.get() * Math.sin(4.8 * t + .38 * Math.sin(2.1 * t))
  })
  const head = useTransform(() => {
    const lift = pressure.get()
    const x = lift * (aim.get() + 1.1 * rub.get() + purr.get())
    const y = 8 - lift * (6.8 + .7 * rub.get() - purr.get())
    const tilt = -7 + lift * (9 + 3 * rub.get() + aim.get())
    return `translate(${x}px, ${y}px) rotate(${tilt}deg)`
  })
  const body = useTransform(() => {
    const sink = weight.get() * (.08 + .009 * Math.cos(3.1 * time.get()))
    return `scale(${1 + sink * .55}, ${1 - sink})`
  })
  const tail = useTransform(() => {
    const t = time.get()
    const thump = (.5 - .5 * Math.cos(2.7 * t + .5 * Math.sin(1.3 * t))) ** 2
    return `rotate(${weight.get() * (12 * thump - 2)}deg)`
  })
  const eyes = useTransform(pressure, [0, .5], [SLEEPING_EYES, HAPPY_EYES])

  return {
    aim,
    head: joint(head, 25, 24),
    body: joint(body, 34, 59),
    tail: joint(tail, 56, 44),
    leftEar: joint(useTransform(() => `rotate(${ears.get() * (-19 + 2 * rub.get())}deg)`), 14, 18),
    rightEar: joint(useTransform(() => `rotate(${ears.get() * (17 + 3 * rub.get())}deg)`), 38, 18),
    bell: joint(useTransform(() => `rotate(${35 * (swing.get() - pressure.get()) - 5 * knead.get()}deg)`), 24, 39),
    leftPaw: usePaw(knead, weight, 1),
    rightPaw: usePaw(knead, weight, -1),
    eyes: motionPaused && held ? HAPPY_EYES : eyes,
  }
}

export type CatRig = ReturnType<typeof useCatRig>

// Cute meow on press, synthesized so no audio file ships. Only a
// meow, no purr. Two harmonics through a formant filter so it reads
// as a voice, loud enough to actually hear on a phone speaker.
function useMeow(held: boolean) {
  useEffect(() => {
    if (!held) return
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    const ctx = new AC()
    void ctx.resume().catch(() => {})
    const t = ctx.currentTime
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(.5, t + .06)
    gain.gain.setValueAtTime(.5, t + .32)
    gain.gain.linearRampToValueAtTime(0, t + .55)
    const formant = ctx.createBiquadFilter()
    formant.type = "bandpass"
    formant.frequency.setValueAtTime(900, t)
    formant.frequency.exponentialRampToValueAtTime(1400, t + .15)
    formant.frequency.exponentialRampToValueAtTime(800, t + .5)
    formant.Q.value = 2.5
    formant.connect(gain).connect(ctx.destination)
    for (const [mult, amp] of [[1, 1], [2, .35], [3, .12]] as const) {
      const osc = ctx.createOscillator()
      const og = ctx.createGain()
      osc.type = "sawtooth"
      osc.frequency.setValueAtTime(520 * mult, t)
      osc.frequency.exponentialRampToValueAtTime(880 * mult, t + .16)
      osc.frequency.exponentialRampToValueAtTime(620 * mult, t + .38)
      osc.frequency.exponentialRampToValueAtTime(440 * mult, t + .55)
      og.gain.value = amp
      osc.connect(og).connect(formant)
      osc.start(t)
      osc.stop(t + .6)
    }
    const timer = window.setTimeout(() => void ctx.close().catch(() => {}), 800)
    return () => window.clearTimeout(timer)
  }, [held])
}

export function WalkingCat({ label, variant, position = "bottom-left" }: { label: string; variant?: CatVariant; position?: CatPosition }) {
  const [storedVariant, setStoredVariant] = useState<CatVariant>("cream")
  const [contact, setContact] = useState<number | string | null>(null)
  const [motionPaused, setMotionPaused] = useState(true)
  const held = contact !== null
  const rig = useCatRig(held, motionPaused)
  useMeow(held)

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)")
    const release = () => setContact(null)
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

  function followHand(e: PointerEvent<HTMLButtonElement>) {
    if (motionPaused) return
    const { left, width } = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - left) / width
    rig.aim.set(Math.max(-1.5, Math.min(3, (x - .39) * 8)))
  }

  function releasePointer(e: PointerEvent<HTMLButtonElement>) {
    if (contact === e.pointerId) setContact(null)
  }

  return (
    <button type="button" className={styles.cat} data-position={position} aria-label={label}
      onPointerDown={e => {
        if (held || e.button !== 0 || !e.isPrimary) return
        e.currentTarget.setPointerCapture(e.pointerId)
        setContact(e.pointerId)
        followHand(e)
      }}
      onPointerMove={e => { if (contact === e.pointerId) followHand(e) }}
      onPointerUp={releasePointer}
      onPointerCancel={releasePointer}
      onLostPointerCapture={releasePointer}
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
