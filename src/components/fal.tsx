"use client"

import { ChevronDownIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import type { Ghazal } from "@/lib/hafez"

const LEAVES = [0, 1, 2]
// cover swing (1s) plus three leaf flips, matching fal.css timings
const OPEN_MS = 2600

export function FalView({ ghazal, animate = false }: { ghazal: Ghazal; animate?: boolean }) {
  const [opening, setOpening] = useState(animate)
  const [tafsirOpen, setTafsirOpen] = useState(false)
  const [long, setLong] = useState(false)
  const tafsir = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const el = tafsir.current
    if (el) setLong(el.scrollHeight > el.clientHeight + 2)
  }, [opening, ghazal.summary])

  useEffect(() => {
    if (!animate) return
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setOpening(false)
    const t = setTimeout(() => setOpening(false), OPEN_MS)
    return () => clearTimeout(t)
  }, [animate, ghazal.id])

  if (opening)
    return (
      <div className="divan-stage" aria-live="polite">
        <div className="divan-book">
          <div className="divan-block">
            <span className="divan-preview-title">{ghazal.title}</span>
            <span>{ghazal.couplets[0]?.[0]}</span>
            <span>{ghazal.couplets[0]?.[1]}</span>
          </div>
          {LEAVES.map((i) => (
            <span key={i} className="divan-leaf" style={{ "--i": i } as React.CSSProperties}>
              <span className="divan-face" />
              <span className="divan-face divan-face-back" />
            </span>
          ))}
          <span className="divan-cover">
            <span className="divan-face divan-cover-front">
              <span className="divan-cover-frame">
                <span>دیوان حافظ</span>
              </span>
            </span>
            <span className="divan-face divan-face-back divan-endpaper" />
          </span>
        </div>
        <p className="text-sm text-muted-foreground">دیوان ورق می‌خورد…</p>
      </div>
    )

  return (
    <div className="fal-reveal lg:grid lg:grid-cols-[1fr_minmax(0,18rem)] lg:items-start lg:gap-8">
      <div className="space-y-5 text-center">
        {ghazal.couplets.map(([a, b], i) => (
          <p key={i} className="text-[17px] leading-8 text-foreground">
            {a}
            <br />
            <span className="text-foreground/85">{b}</span>
          </p>
        ))}
        <p className="pt-1 text-xs text-muted-foreground">حافظ، {ghazal.title}، از گنجور</p>
      </div>
      {ghazal.summary && (
        <section className="mt-6 rounded-2xl border bg-card p-4 text-start lg:mt-0" aria-labelledby="tafsir-title">
          <h3 id="tafsir-title" className="text-base font-extrabold text-gold">
            تفسیر
          </h3>
          <p ref={tafsir} className={"mt-2 text-[15px] leading-8 text-foreground/90 " + (tafsirOpen ? "" : "line-clamp-4 lg:line-clamp-none")}>{ghazal.summary}</p>
          {long && !tafsirOpen && (
            <button type="button" className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-gold lg:hidden" onClick={() => setTafsirOpen(true)}>
              بیشتر
              <ChevronDownIcon className="size-4" />
            </button>
          )}
        </section>
      )}
    </div>
  )
}
