"use client"

import { ChevronDownIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import type { Ghazal } from "@/lib/types"

// one short cover flip, matching the CSS timing
const OPEN_MS = 700

export function FalView({ ghazal, animate = false, en = false, large = false }: { ghazal: Ghazal; animate?: boolean; en?: boolean; large?: boolean }) {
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
      <div className={"divan-stage" + (large ? " divan-stage-large" : "")} aria-live="polite">
        <div className="divan-book">
          <div className="divan-block">
            <span className="divan-preview-title">{ghazal.title}</span>
            <span>{ghazal.couplets[0]?.[0]}</span>
            <span>{ghazal.couplets[0]?.[1]}</span>
          </div>
          <span className="divan-cover">
            <span className="divan-face divan-cover-front">
              <span className="divan-cover-frame">
                <span>{en ? "Divan of Hafez" : "دیوان حافظ"}</span>
              </span>
            </span>
            <span className="divan-face divan-face-back divan-endpaper" />
          </span>
        </div>
        <p className={(large ? "text-lg" : "text-sm") + " text-muted-foreground"}>{en ? "Opening the Divan…" : "دیوان ورق می‌خورد…"}</p>
      </div>
    )

  return (
    <div className={"fal-reveal lg:grid lg:items-start " + (large ? "lg:grid-cols-[1fr_minmax(0,24rem)] lg:gap-12" : "lg:grid-cols-[1fr_minmax(0,18rem)] lg:gap-8")}>
      <div className={(large ? "space-y-7" : "space-y-5") + " text-center"}>
        {ghazal.couplets.map(([a, b], i) => (
          <p key={i} className={(large ? "text-xl leading-10 sm:text-3xl sm:leading-[3.4rem]" : "text-[17px] leading-8") + " text-foreground"}>
            {a}
            <br />
            <span className="text-foreground/85">{b}</span>
          </p>
        ))}
        <p className={(large ? "pt-3 text-sm" : "pt-1 text-xs") + " text-muted-foreground"}>{en ? "Hafez, " + ghazal.title + ", via Ganjoor" : "حافظ، " + ghazal.title + "، از گنجور"}</p>
      </div>
      {ghazal.summary && (
        <section className={"rounded-2xl border bg-card text-start lg:mt-0 " + (large ? "mt-10 p-6 sm:p-8" : "mt-6 p-4")} aria-labelledby="tafsir-title">
          <h3 id="tafsir-title" className={(large ? "text-xl sm:text-2xl" : "text-base") + " font-extrabold text-gold"}>
            {en ? "Interpretation" : "تفسیر"}
          </h3>
          <p ref={tafsir} className={"mt-2 text-foreground/90 " + (large ? "text-base leading-9 sm:text-lg sm:leading-10" : "text-[15px] leading-8") + (tafsirOpen || large ? "" : " line-clamp-4 lg:line-clamp-none")}>{ghazal.summary}</p>
          {long && !tafsirOpen && !large && (
            <button type="button" className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-gold lg:hidden" onClick={() => setTafsirOpen(true)}>
              {en ? "More" : "بیشتر"}
              <ChevronDownIcon className="size-4" />
            </button>
          )}
        </section>
      )}
    </div>
  )
}
