"use client"

import { useEffect, useRef, useState } from "react"

import { EnvelopeSeal, Logo, Wordmark } from "@/components/logo"
import styles from "./header-brand.module.css"

const designs = ["kashan", "gelim", "termeh", "balochi", "qashqai", "golvani", "lori"]

function Envelope({ index }: { index: number | null }) {
  // Keep the previous fabric in place until the next SVG has loaded.
  const [shown, setShown] = useState<number | null>(null)
  const [previous, setPrevious] = useState<number | null>(null)
  const layers = [...new Set([previous, shown, index])].filter(layer => layer !== null)
  const active = index !== null && shown !== null

  return (
    <span className={styles.mark} data-active={active}>
      <Logo className="size-full" />
      {layers.map((layer) => {
        const layout = layer % 3
        const design = designs[layer % designs.length]
        return (
          <svg
            key={layer}
            className={styles.fabric}
            data-visible={active && (layer === shown || layer === previous)}
            onTransitionEnd={(event) => {
              if (event.propertyName !== "clip-path") return
              if (layer === shown) {
                setPrevious(null)
                if (index === null) setShown(null)
              }
            }}
            viewBox="0 0 512 512"
            aria-hidden
          >
            <image
              href={`/icons/envelopes/${design}-${layout === 2 ? "frame" : "sides"}.svg`}
              transform={layout === 1 ? "rotate(90 256 256)" : undefined}
              width="512" height="512"
              onLoad={() => {
                if (index !== layer) return
                setPrevious(shown)
                setShown(layer)
              }}
            />
            <g transform="translate(256 256)">
              <g className={styles.seal}><EnvelopeSeal /></g>
            </g>
          </svg>
        )
      })}
      {active && <span key={`light-${shown}`} aria-hidden className={styles.light} />}
    </span>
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
    const timeout = setTimeout(() => setIndex(null), 2200)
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
        <Envelope index={index} />
      </button>
      {linked ? <a href="/" className="min-w-0 flex-1">{name}</a> : name}
    </div>
  )
}
