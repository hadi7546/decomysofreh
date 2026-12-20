"use client"

import { useEffect, useRef, useState } from "react"
import { motion, useAnimationControls, useReducedMotion } from "motion/react"
import { CatArt, type CatVariant } from "./cat-art"
import styles from "./walking-cat.module.css"

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms))

export function WalkingCat({ label, variant }: { label: string; variant?: CatVariant }) {
  const reduced = useReducedMotion()
  const controls = useAnimationControls()
  const [standing, setStanding] = useState(false)
  const [storedVariant, setStoredVariant] = useState<CatVariant>("cream")
  useEffect(() => {
    const v = localStorage.getItem("yalda-cat-variant")
    if (v === "cream" || v === "black" || v === "garfield") setStoredVariant(v)
  }, [])
  const [awake, setAwake] = useState(false)
  const busy = useRef(false)
  const timers = useRef<number[]>([])

  useEffect(() => () => { timers.current.forEach(clearTimeout) }, [])

  async function play() {
    if (busy.current) return
    busy.current = true
    setAwake(true)
    if (reduced) {
      await wait(1600)
      setAwake(false)
      busy.current = false
      return
    }
    // Squash, then push itself upright.
    await controls.start({ scaleY: 0.88, scaleX: 1.1, rotate: 0, y: 0, x: 0, transition: { type: "spring", stiffness: 420, damping: 18 } })
    setStanding(true)
    await controls.start({
      scaleY: [1.12, 0.96, 1], scaleX: [0.92, 1.04, 1], y: [0, -16, -10], rotate: [0, -4, 2],
      transition: { duration: 0.55, ease: [0.2, 0.9, 0.3, 1.2] },
    })
    // Wobble grows: it really cannot control itself.
    await controls.start({
      rotate: [2, -7, 9, -14, 18, -24, 30],
      x: [0, -3, 4, -6, 8, -9, 11],
      y: [-10, -12, -9, -13, -8, -12, -6],
      scaleY: [1, 1.03, 0.97, 1.04, 0.96, 1.03, 0.98],
      transition: { duration: 1.45, ease: "easeInOut" },
    })
    // Tips past the point of no return and flops over.
    await controls.start({
      rotate: [30, 58, 86, 76, 84, 80],
      x: [11, 26, 38, 36, 38, 37],
      y: [-6, 2, 10, 4, 9, 8],
      scaleY: [0.98, 1.05, 0.82, 1.08, 0.94, 1],
      scaleX: [1, 0.96, 1.16, 0.94, 1.05, 1],
      transition: { duration: 0.85, ease: [0.5, 0, 0.8, 1] },
    })
    await wait(650)
    // Settles back into the curled sleeping pose.
    setStanding(false)
    setAwake(false)
    await controls.start({
      rotate: 0, x: 0, y: 0, scaleY: [0.86, 1.05, 1], scaleX: [1.12, 0.97, 1],
      transition: { type: "spring", stiffness: 190, damping: 13, mass: 1 },
    })
    busy.current = false
  }

  return (
    <button type="button" className={styles.cat} aria-label={label}
      onPointerDown={(e) => { if (e.button === 0 && e.isPrimary) void play() }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); void play() } }}>
      <motion.span className={styles.body} animate={controls} initial={{ rotate: 0, x: 0, y: 0, scaleX: 1, scaleY: 1 }}>
        <span className={styles.breath}><CatArt awake={awake} standing={standing} variant={variant ?? storedVariant} /></span>
      </motion.span>
    </button>
  )
}
