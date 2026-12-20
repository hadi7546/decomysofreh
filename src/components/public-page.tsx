"use client"

import { useEffect, useState } from "react"

import { Logo } from "@/components/logo"
import { CARPETS, designImage, type CarpetKey } from "@/lib/catalog"
import { PublicCarpet, sampleTiles, type CarpetTile } from "@/components/public-carpet"

type Tile = { id: string; name: string; design: string; items: number }
type Data = { total: number; publicCount: number; top: Tile[]; recent: Tile[]; tiles?: CarpetTile[] }

// Preview seed (real top sofrehs, 2026-12-20) so the local preview renders
// without a backend. Production data comes from /api/public-page, which
// only lists opt-in public sofrehs.
const SEED: Data = {
  total: 69856,
  publicCount: 1067,
  top: [
    ["پسرچادری", "balochi", 480], ["ژیـلـآ", "kashan", 267], ["NaNa", "balochi", 260],
    ["برای محا", "kashan", 227], ["ریحانه .", "toranj", 220], ["آدسای", "balochi", 220],
    ["ساحل", "kashan", 191], ["مسلك .", "lori", 182], ["خورشید", "termeh", 167],
    ["راوینا", "balochi", 155], ["سپهر", "gelim", 153], ["مهشوف", "golvani", 152],
  ].map(([name, design, items], i) => ({ id: "seed" + i, name: name as string, design: design as string, items: items as number })),
  recent: [],
}
SEED.recent = [...SEED.top].reverse()

const fa = (n: number) => n.toLocaleString("fa-IR")
const carpet = (d: string): CarpetKey => (d in CARPETS ? (d as CarpetKey) : "toranj")
const TINT: Record<string, string> = {
  toranj: "linear-gradient(160deg,#7a1f2b,#4a121c)", kashan: "linear-gradient(160deg,#274156,#16232f)",
  qashqai: "linear-gradient(160deg,#8a4b1f,#54300f)", termeh: "linear-gradient(160deg,#5b2a4a,#35182c)",
  gelim: "linear-gradient(160deg,#6b5a2a,#40361a)", lori: "linear-gradient(160deg,#3f5a3a,#24351f)",
  balochi: "linear-gradient(160deg,#7a2e1d,#4a1c10)", golvani: "linear-gradient(160deg,#2a5a5e,#173638)",
}

function TileCard({ t, rank }: { t: Tile; rank?: number }) {
  return (
    <a href={"/s/" + t.id} className="group relative block overflow-hidden rounded-2xl border border-foreground/10" style={{ background: TINT[carpet(t.design)] }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={designImage(carpet(t.design), 240)} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.opacity = "0" }} className="aspect-[3/4] w-full object-cover transition duration-300 group-hover:scale-[1.03]" />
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
      .then((d) => { if (d && d.top?.length) setData(d) })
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
          این‌ها سفره‌هایی‌ان که صاحبشون عمومی‌شون کرده.
        </p>
      </section>

      <section className="pb-12">
        <PublicCarpet tiles={data.tiles?.length ? data.tiles : sampleTiles(1067)} demo={!data.tiles?.length} />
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

      <section className="mt-12">
        <h2 className="text-xl font-extrabold">تازه‌ترین سفره‌های عمومی</h2>
        <p className="mt-1 text-sm text-foreground/60">{fa(data.publicCount)} سفره عمومی شده؛ روی هرکدوم بزن و یه چیدنی روش بذار.</p>
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {data.recent.slice(0, 24).map((t) => <TileCard key={t.id} t={t} />)}
        </div>
      </section>
    </main>
  )
}
