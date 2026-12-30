"use client"

import { useEffect, useRef, useState } from "react"

import { EnvelopePaper, EnvelopeSeal, Logo, Wordmark } from "@/components/logo"
import styles from "./header-brand.module.css"

const designs = ["kashan", "gelim", "termeh", "balochi", "qashqai", "golvani", "lori"]
const layoutCount = 3
export const envelopeVariantCount = designs.length * layoutCount

export function Envelope({ index, intro = false }: { index: number | null; intro?: boolean }) {
  // Keep the previous fabric in place until the next SVG has loaded.
  const [shown, setShown] = useState<number | null>(intro ? index : null)
  const [previous, setPrevious] = useState<number | null>(null)
  const layers = [...new Set([previous, shown, index])].filter(layer => layer !== null)
  const active = index !== null && shown !== null

  return (
    <span className={styles.mark} data-active={active}>
      <Logo className="size-full" />
      {layers.map((layer) => {
        const layout = layer % layoutCount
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
            {/* Keep the original paper on the folds outside the pattern. */}
            {layout !== 2 && <EnvelopePaper />}
            <image
              clipPath={layout === 2 ? undefined : "path('M25.37 25.37L256 264L486.63 25.37Q496 34.74 496 48V464Q496 477.26 486.63 486.63L256 248L25.37 486.63Q16 477.26 16 464V48Q16 34.74 25.37 25.37Z')"}
              href={`/icons/envelopes/${design}-${layout === 2 ? "frame" : "sides"}.svg`}
              transform={layout === 1 ? "rotate(90 256 256)" : undefined}
              width="512" height="512"
              onLoad={() => {
                if (intro || index !== layer) return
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
  const next = useRef(0)
  const [index, setIndex] = useState<number | null>(null)
  const [hovered, setHovered] = useState(false)

  useEffect(() => {
    if (!hovered || index !== null) return
    const timeout = setTimeout(() => setIndex(next.current++), 120)
    return () => clearTimeout(timeout)
  }, [hovered, index])

  useEffect(() => {
    if (hovered || index === null) return
    const timeout = setTimeout(() => setIndex(null), 2200)
    return () => clearTimeout(timeout)
  }, [hovered, index])

  const name = englishName ? <span className="text-[15px] font-bold text-gold">{englishName}</span> : <Wordmark />
  return (
    <div
      className={styles.brand}
      data-header-brand=""
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") return
        setHovered(true)
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "mouse") return
        setHovered(false)
        setIndex(null)
      }}
    >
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
