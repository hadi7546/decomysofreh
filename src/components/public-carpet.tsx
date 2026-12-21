"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, Hand, Maximize, Minus, Plus, Search, X } from "lucide-react"

import type { Tile } from "./public-carpet-art"
import { mountCarpet } from "./public-carpet-view"

const button = "grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-gold hover:bg-secondary focus-visible:outline-gold [&>svg]:size-5"
const panel = "border border-gold/25 bg-[#24151a]/95 shadow-lg"
const hintKey = "public-carpet-explored"

function normalize(name: string) {
  return name.toLowerCase().replace(/ي/g, "ی").replace(/ك/g, "ک")
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 1776))
    .replace(/[\s\u200cـ\u064b-\u065f]/g, "")
}

export function PublicCarpet({ tiles, demo = false }: { tiles: Tile[]; demo?: boolean }) {
  const surface = useRef<HTMLCanvasElement>(null)
  const tooltip = useRef<HTMLDivElement>(null)
  const view = useRef<ReturnType<typeof mountCarpet> | null>(null)
  const [selected, select] = useState(-1)
  const [hint, setHint] = useState(false)
  const [search, setSearch] = useState(false)
  const [query, setQuery] = useState("")
  const tile = tiles[selected]
  const names = useMemo(() => tiles.map(tile => normalize(tile.name)), [tiles])
  const term = normalize(query)
  const matches: number[] = []
  if (search && term) {
    for (let i = 0; i < names.length; i++) {
      if (names[i] === term) {
        matches.unshift(i)
        if (matches.length > 6) matches.pop()
      } else if (matches.length < 6 && names[i].includes(term)) matches.push(i)
    }
  }

  const explored = useRef(false)
  const dismiss = useCallback(() => {
    if (explored.current) return
    explored.current = true
    setHint(false)
    try { localStorage.setItem(hintKey, "1") } catch {}
  }, [])
  useEffect(() => {
    try { setHint(!localStorage.getItem(hintKey)) } catch { setHint(true) }
    const canvas = surface.current!
    const controller = mountCarpet(canvas, tooltip.current!, tiles, demo, select, dismiss)
    view.current = controller
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: "ease-out" })
    }
    return () => {
      controller.destroy()
      view.current = null
    }
  }, [tiles, demo, dismiss])

  function closeSearch(index?: number) {
    setSearch(false)
    setQuery("")
    if (index !== undefined) view.current?.focus(index)
    surface.current?.focus({ preventScroll: true })
  }

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden text-foreground" onPointerDownCapture={hint ? dismiss : undefined}>
      <canvas ref={surface} tabIndex={0} aria-label="سفره‌های عمومی" aria-describedby="carpet-guide"
        onPointerDown={() => { if (search) closeSearch() }}
        className="block size-full touch-none cursor-grab outline-gold -outline-offset-2 active:cursor-grabbing" />
      <span id="carpet-guide" className="sr-only">
        با کلیدهای جهت‌دار سفره رو انتخاب کن، با مثبت و منفی زوم کن و با صفر همه رو ببین.
        {!demo && " برای ورود کلید اینتر رو بزن."}
      </span>
      <div hidden ref={tooltip} aria-hidden className={panel + " pointer-events-none absolute max-w-[75%] truncate rounded-full px-3 py-2 text-sm"} />

      <div className="pointer-events-none absolute inset-x-0 bottom-[max(0.875rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-3 px-3">
        {search ? (
          <form role="search" className={panel + " pointer-events-auto w-full max-w-sm rounded-3xl p-1"}
            onKeyDown={e => { if (e.key === "Escape") closeSearch() }}
            onSubmit={e => { e.preventDefault(); if (matches.length) closeSearch(matches[0]) }}>
            <div className="flex items-center">
              <button className={button} aria-label="پیدا کردن سفره"><Search /></button>
              <input autoFocus value={query} onChange={e => setQuery(e.target.value)} aria-label="جست‌وجوی نام سفره"
                placeholder="نام سفره رو بنویس…" className="min-w-0 flex-1 bg-transparent px-1 py-2 outline-none" />
              <button type="button" className={button} aria-label="بستن جست‌وجو" onClick={() => closeSearch()}><X /></button>
            </div>
            {term && <div className="max-h-[32dvh] overflow-y-auto border-t border-border">
              {!matches.length && <p role="status" className="p-3 text-center text-sm">سفره‌ای با این نام پیدا نشد.</p>}
              {matches.map(i => (
                <button key={i} type="button" onClick={() => closeSearch(i)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm hover:bg-secondary">
                  <bdi className="truncate">{tiles[i].name}</bdi>
                  <span className="shrink-0 text-gold">{tiles[i].items.toLocaleString("fa")} چیدنی</span>
                </button>
              ))}
            </div>}
          </form>
        ) : (
          <>
            <div aria-live="polite" className="max-w-full">
              {tile ? (
                <div className={panel + " pointer-events-auto flex max-w-[min(24rem,90vw)] items-center gap-2 rounded-full pe-2 text-sm"}>
                  <button className={button} aria-label="لغو انتخاب" onClick={() => view.current?.close()}><X /></button>
                  <div className="min-w-0 py-1.5">
                    <div dir="auto" className="truncate font-bold">{tile.name}</div>
                    <div className="text-xs text-muted-foreground">{tile.items.toLocaleString("fa")} چیدنی</div>
                  </div>
                  {demo ? <span className="shrink-0 px-2 text-gold">نمونه</span> :
                    <a href={"/s/" + encodeURIComponent(tile.id)} className="flex shrink-0 items-center gap-1 rounded-full bg-gold px-3 py-2 font-bold text-background">
                      ورود <ArrowLeft className="size-4" />
                    </a>}
                </div>
              ) : hint && (
                <div className={panel + " flex items-center gap-2 rounded-full px-4 py-2 text-sm"}>
                  <Hand className="size-4 text-gold" /> بکش و زوم کن
                </div>
              )}
            </div>
            <div className={panel + " pointer-events-auto flex items-center rounded-full p-1"} onClick={dismiss}>
              <button className={button} aria-label="جست‌وجوی سفره" onClick={() => setSearch(true)}><Search /></button>
              <span className="mx-1 h-5 w-px bg-gold/25" />
              <button className={button} aria-label="بزرگ‌نمایی" onClick={() => view.current?.zoom(1.8)}><Plus /></button>
              <button className={button} aria-label="کوچک‌نمایی" onClick={() => view.current?.zoom(1/1.8)}><Minus /></button>
              <button className={button} aria-label="نمایش همه‌ی سفره‌ها" onClick={() => view.current?.reset()}><Maximize /></button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
