"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { Envelope, envelopeVariantCount } from "@/components/header-brand"
import { Wordmark } from "@/components/logo"
import styles from "./splash.module.css"

const storageKey = "splash.nextEnvelope"
let fallbackIndex: number | undefined

function nextEnvelope() {
  let index = fallbackIndex ?? Math.floor(Math.random() * envelopeVariantCount)
  try {
    const stored = Number(localStorage.getItem(storageKey) ?? NaN)
    if (Number.isInteger(stored) && stored >= 0 && stored < envelopeVariantCount) index = stored
    localStorage.setItem(storageKey, String((index + 1) % envelopeVariantCount))
  } catch {
    // Keep rotating within this page when browser storage is blocked.
  }
  fallbackIndex = (index + 1) % envelopeVariantCount
  return index
}

export function Splash() {
  const [dismissed, setDismissed] = useState(false)
  const [theme, setTheme] = useState<number | null>(null)
  const selected = useRef<number | null>(null)
  const splash = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const root = splash.current
    const brand = document.querySelector("[data-header-brand]")
    if (dismissed || !root || !brand || !root.offsetWidth) return

    const skip = () => setDismissed(true)
    if (window.scrollY) return skip()

    // Choose once per visible splash, including Strict Mode effect replays.
    selected.current ??= nextEnvelope()
    setTheme(selected.current)

    // Measure the real header, including its responsive margins and any flex shrink.
    const place = (part: HTMLElement, target: Element) => {
      const rect = target.getBoundingClientRect()
      const x = rect.left + rect.width / 2 - part.offsetLeft - part.offsetWidth / 2
      const y = rect.top + rect.height / 2 - part.offsetTop - part.offsetHeight / 2
      part.style.setProperty("--destination", `translate(${x}px, ${y}px) scale(${rect.width / part.offsetWidth})`)
    }
    const icon = brand.querySelector("button")
    const name = brand.querySelector("a svg")
    if (icon && name) {
      place(root.querySelector<HTMLElement>(`.${styles.icon}`)!, icon)
      place(root.querySelector<HTMLElement>(`.${styles.name}`)!, name)
    }

    window.addEventListener("scroll", skip)
    window.addEventListener("resize", skip)
    window.addEventListener("focusin", skip)
    return () => {
      window.removeEventListener("scroll", skip)
      window.removeEventListener("resize", skip)
      window.removeEventListener("focusin", skip)
    }
  }, [dismissed])

  if (dismissed) return null

  return (
    <div
      ref={splash}
      aria-hidden
      className={styles.splash}
      onClick={() => setDismissed(true)}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget) setDismissed(true)
      }}
    >
      <div className={styles.icon}><Envelope key={theme} index={theme} intro /></div>
      <div className={styles.name}><Wordmark /></div>
    </div>
  )
}
