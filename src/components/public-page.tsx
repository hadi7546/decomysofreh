"use client"

import { useEffect, useMemo, useState } from "react"

import { Logo } from "@/components/logo"
import { PublicCarpet, sampleTiles, type CarpetTile } from "@/components/public-carpet"

type Tile = { id: string; name: string; items: number; design: string; dots?: string }
type Wire = [string, string, number, string, string]
type Data = { total: number; publicCount: number; top: Tile[]; tiles?: CarpetTile[] }

// Preview seed (real top sofrehs + eligible count, 2026-12-20) so the
// local preview renders without a backend. Production data comes from
// /api/public-page, which only lists sofrehs whose owner opted in AND
// that use a built-in design (no custom uploaded image).
const SEED: Data = {
  total: 69856,
  publicCount: 1010,
  top: [
    ["پسرچادری", 480, "balochi"], ["ژیـلـآ", 267, "toranj"], ["NaNa", 260, "kashan"], ["برای محا", 227, "golvani"],
    ["ریحانه .", 220, "termeh"], ["آدسای", 220, "balochi"], ["ساحل", 191, "toranj"], ["مسلك .", 182, "kashan"],
    ["خورشید", 167, "golvani"], ["راوینا", 155, "lori"], ["سپهر", 153, "gelim"], ["مهشوف", 152, "qashqai"],
  ].map(([name, items, design], i) => ({ id: "seed" + i, name: name as string, items: items as number, design: design as string,
    dots: sampleTiles(1)[0].dots })),
}

export function PublicPage() {
  const [data, setData] = useState<Data>(SEED)
  useEffect(() => {
    fetch("/api/public-page")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.tiles?.length || d?.top?.length) { const un = ([id, name, items, design, dots]: Wire): Tile => ({ id, name, items, design, dots }); setData({ total: d.total, publicCount: d.publicCount, top: d.top.map(un), tiles: d.tiles?.map(un) }) } })
      .catch(() => {})
  }, [])

  const carpetTiles = useMemo(() => data.tiles?.length ? data.tiles : sampleTiles(1010), [data.tiles])

  return (
    <main className="mx-auto w-full max-w-6xl px-5 pt-5 pb-16">
      <header className="flex h-10 items-center justify-between">
        <a href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
          <Logo className="size-6" /> سفره‌مو بچین
        </a>
        <a href="/" className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-background">سفره بنداز</a>
      </header>

      <section className="pt-6 pb-12">
        <PublicCarpet tiles={carpetTiles} demo={!data.tiles?.length} />
      </section>
    </main>
  )
}
