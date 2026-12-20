"use client"

import { useEffect, useState } from "react"

import { Logo } from "@/components/logo"
import { designPalettes, PublicCarpet, sampleTiles, type CarpetTile } from "@/components/public-carpet"

type Tile = { id: string; name: string; items: number; design: string }
type Wire = [string, string, number, string]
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
  ].map(([name, items, design], i) => ({ id: "seed" + i, name: name as string, items: items as number, design: design as string })),
}

const fa = (n: number) => n.toLocaleString("fa-IR")

// CSS echo of the canvas motifs: each built-in design in its own
// palette, no image loads.
function carpetStyle(design: string): React.CSSProperties {
  const [base, thread] = designPalettes.get(design) ?? designPalettes.get("toranj")!
  const line = thread + "59"
  const patterns: Record<string, [string, string]> = {
    toranj: [`radial-gradient(circle at 50% 42%, transparent 26%, ${line} 27%, transparent 30%), radial-gradient(circle at 50% 42%, ${thread} 4%, transparent 5%)`, "100% 100%"],
    kashan: [`radial-gradient(circle, ${line} 18%, transparent 20%)`, "34px 34px"],
    qashqai: [`repeating-linear-gradient(45deg, ${line} 0 3px, transparent 3px 18px)`, "auto"],
    termeh: [`radial-gradient(ellipse 40% 60% at 50% 50%, transparent 55%, ${line} 58%, transparent 62%)`, "44px 58px"],
    gelim: [`repeating-linear-gradient(0deg, ${line} 0 5px, transparent 5px 26px)`, "auto"],
    lori: [`repeating-linear-gradient(45deg, ${line} 0 2px, transparent 2px 22px), repeating-linear-gradient(-45deg, ${line} 0 2px, transparent 2px 22px)`, "auto"],
    balochi: [`radial-gradient(circle, transparent 30%, ${line} 32%, transparent 36%)`, "40px 40px"],
    golvani: [`radial-gradient(circle, ${thread} 8%, transparent 10%), radial-gradient(circle, transparent 34%, ${line} 36%, transparent 40%)`, "46px 46px"],
  }
  const [backgroundImage, backgroundSize] = patterns[design] ?? patterns.toranj
  return { backgroundColor: base, backgroundImage, backgroundSize }
}

function TileCard({ t, rank }: { t: Tile; rank?: number }) {
  return (
    <a href={"/s/" + t.id} className="group relative block overflow-hidden rounded-2xl border border-foreground/10" style={carpetStyle(t.design)}>
      {/* Palette + pattern of the built-in design; custom uploaded images never reach this page. */}
      <span className="block aspect-[3/4] w-full" />
      {rank !== undefined && (
        <span className="absolute top-2 right-2 rounded-full bg-black/55 px-2 py-0.5 text-xs font-bold text-gold backdrop-blur">
          {fa(rank + 1)}
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-3 pt-8 pb-2.5 text-white">
        <span className="block truncate text-sm font-bold">{t.name}</span>
        <span className="block text-xs text-white/80">{fa(t.items)} چیدنی</span>
      </span>
    </a>
  )
}

export function PublicPage() {
  const [data, setData] = useState<Data>(SEED)
  useEffect(() => {
    fetch("/api/public-page")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.top?.length) { const un = ([id, name, items, design]: Wire): Tile => ({ id, name, items, design }); setData({ total: d.total, publicCount: d.publicCount, top: d.top.map(un), tiles: d.tiles?.map(un) }) } })
      .catch(() => {})
  }, [])

  return (
    <main className="mx-auto w-full max-w-6xl px-5 pt-5 pb-16">
      <header className="flex h-10 items-center justify-between">
        <a href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
          <Logo className="size-6" /> سفره‌مو بچین
        </a>
        <a href="/" className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-background">سفره بنداز</a>
      </header>

      <section className="py-10 text-center">
        <h1 className="text-3xl font-extrabold sm:text-4xl">سفره‌های یلدا</h1>
        <p className="mx-auto mt-3 max-w-md leading-8 text-foreground/75">
          تا الان <b className="text-gold">{fa(data.total)}</b> سفره انداخته شده.
          این‌ها سفره‌هایی‌ان که صاحبشون عمومی‌شون کرده و از طرح‌های خود سایت استفاده می‌کنن.
        </p>
      </section>

      <section className="pb-12">
        <PublicCarpet tiles={data.tiles?.length ? data.tiles : sampleTiles(1010)} demo={!data.tiles?.length} />
        <p className="mt-3 text-center text-sm text-foreground/60">
          هر خونهٔ این فرش یه سفرهٔ عمومیه؛ {fa(data.publicCount)} سفره کنار هم.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-extrabold">پُرچیدنی‌ترین سفره‌ها</h2>
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {data.top.slice(0, 12).map((t, i) => <TileCard key={t.id} t={t} rank={i} />)}
        </div>
      </section>

    </main>
  )
}
