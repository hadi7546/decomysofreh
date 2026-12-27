"use client"

import { useEffect, useId, useRef, useState } from "react"

import { EnvelopeSeal, Logo, Wordmark } from "@/components/logo"
import styles from "./header-brand.module.css"

const designs = ["kashan", "gelim", "termeh", "balochi", "qashqai", "golvani", "lori"]

function PatternedEnvelope({ index }: { index: number }) {
  const id = useId()
  const layout = index % 3
  const design = designs[index % designs.length]
  // The horizontal design is the side panels turned a quarter turn.
  const face = (
    <image
      href={`/icons/envelopes/${design}-${layout === 2 ? "frame" : "sides"}.svg`}
      transform={layout === 1 ? "rotate(90 256 256)" : undefined}
      width="512" height="512"
    />
  )

  return (
    <svg viewBox="0 0 512 512" aria-hidden className="size-full overflow-visible">
      <defs>
        <clipPath id={id + "-flap"}><path d="M0 0H512L256 258Z" /></clipPath>
        <clipPath id={id + "-body"}><path d="M0 0L256 256 512 0V512H0Z" /></clipPath>
      </defs>
      <g transform="translate(256 256)">
        <g className={styles.travel}>
          <g transform="translate(-256 -256)">
            <g transform="translate(0 16) scale(1 -1)">
              <g className={styles.back} transform="scale(1 0)">
                <path fill="#C5A276" d="M24 24Q22 2 40-17L242-239Q256-253 270-239L472-17Q490 2 488 24Z" transform="scale(1 -1)" />
              </g>
            </g>
            <rect x="16" y="16" width="480" height="480" rx="32" fill="#BE996D" />
            <g className={styles.paper} transform="translate(0 60)">
              <rect x="58" width="396" height="418" rx="25" fill="#FFF9F0" />
              {[332, 256, 180].map((x, i) => (
                <g key={x} transform={`translate(${x} 86)`}>
                  <circle className={styles["pulse" + i]} r="23" opacity="0" fill="var(--logo-seal, #A61E2A)" />
                </g>
              ))}
            </g>
            <g clipPath={`url(#${id}-body)`}>{face}</g>
            <g transform="translate(0 16)">
              <g className={styles.front}>
                <g transform="translate(0 -16)" clipPath={`url(#${id}-flap)`}>{face}</g>
              </g>
            </g>
          </g>
          <g className={styles.stamp}><EnvelopeSeal /></g>
        </g>
      </g>
    </svg>
  )
}

export function HeaderBrand({ englishName, linked = true }: { englishName?: string; linked?: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const next = useRef(0)
  const [index, setIndex] = useState<number | null>(null)
  const [hovered, setHovered] = useState(false)

  useEffect(() => {
    const header = root.current?.closest("header") ?? root.current
    if (!header) return
    const enter = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return
      setHovered(true)
      setIndex(next.current++)
    }
    const leave = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return
      setHovered(false)
      setIndex(null)
    }
    header.addEventListener("pointerenter", enter)
    header.addEventListener("pointerleave", leave)
    return () => {
      header.removeEventListener("pointerenter", enter)
      header.removeEventListener("pointerleave", leave)
    }
  }, [])

  useEffect(() => {
    if (hovered || index === null) return
    const timeout = setTimeout(() => setIndex(null), 3400)
    return () => clearTimeout(timeout)
  }, [hovered, index])

  const name = englishName ? <span className="text-[15px] font-bold text-gold">{englishName}</span> : <Wordmark />
  return (
    <div ref={root} className={styles.brand}>
      <button
        type="button"
        aria-label={englishName ? "Change envelope pattern" : "تغییر طرح پاکت"}
        className={styles.envelope}
        onClick={() => setIndex(next.current++)}
      >
        {index === null ? <Logo className="size-full" /> : <PatternedEnvelope key={index} index={index} />}
      </button>
      {linked ? <a href="/" className="min-w-0 flex-1">{name}</a> : name}
    </div>
  )
}
