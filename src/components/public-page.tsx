"use client"

import { useEffect, useMemo, useState } from "react"

import { Logo } from "@/components/logo"
import { decodeDots, designPalettes, itemColors, PublicCarpet, sampleTiles, type CarpetTile } from "@/components/public-carpet"
import { designImage, itemArtImage, ITEMS, type CarpetKey, type ItemKind } from "@/lib/catalog"

type Tile = { id: string; name: string; items: number; design: string; dots?: string }
type Wire = [string, string, number, string, string]
type ItemStat = { kind: string; count: number }
type Data = { total: number; publicCount: number; totalItems: number; itemStats: ItemStat[]; top: Tile[]; tiles?: CarpetTile[] }

// Preview seed (real top sofrehs + eligible count, 2026-12-20) so the
// local preview renders without a backend. Production data comes from
// /api/public-page, which only lists sofrehs whose owner opted in AND
// that use a built-in design (no custom uploaded image).
const SEED: Data = {
  total: 69856,
  publicCount: 1010,
  totalItems: 48213,
  itemStats: [
    ["watermelon", 6120], ["pomegranate", 5844], ["ajil", 5210], ["divan", 4932], ["tea", 4105],
    ["candle", 3860], ["shirini", 3544], ["tangerine", 2980], ["persimmon", 2611], ["termeh", 2204],
    ["basloogh", 1987], ["masghati", 1640], ["pumpkin", 1322], ["beetroot", 980], ["teaglass", 864],
    ["chocolate", 742], ["flowerpot", 618], ["pinecone", 450],
  ].map(([kind, count]) => ({ kind: kind as string, count: count as number })),
  top: [
    ["پسرچادری", 480, "balochi"], ["ژیـلـآ", 267, "toranj"], ["NaNa", 260, "kashan"], ["برای محا", 227, "golvani"],
    ["ریحانه .", 220, "termeh"], ["آدسای", 220, "balochi"], ["ساحل", 191, "toranj"], ["مسلك .", 182, "kashan"],
    ["خورشید", 167, "golvani"], ["راوینا", 155, "lori"], ["سپهر", 153, "gelim"], ["مهشوف", 152, "qashqai"],
  ].map(([name, items, design], i) => ({ id: "seed" + i, name: name as string, items: items as number, design: design as string,
    dots: sampleTiles(1)[0].dots })),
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
  const medal = ["🥇", "🥈", "🥉"][rank ?? 9]
  return (
    <a href={"/s/" + t.id} className="group relative block overflow-hidden rounded-2xl border border-gold/25 shadow-lg shadow-black/30 transition duration-300 hover:-translate-y-1 hover:border-gold/60 hover:shadow-gold/10" style={carpetStyle(t.design)}>
      {/* The real built-in carpet art; custom uploaded images never reach this page. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={designImage(t.design as CarpetKey, 540)} alt="" loading="lazy" className="block aspect-[3/4] w-full object-cover" onError={(e) => { e.currentTarget.style.display = "none" }} />
      {decodeDots(t.dots).slice(0, 35).map((d, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={i} src={itemArtImage(d.kind as ItemKind)} alt="" loading="lazy"
          className="absolute w-[17%] -translate-x-1/2 -translate-y-1/2 drop-shadow-[0_2px_2px_rgba(0,0,0,.45)]"
          style={{ left: `${d.x * 100}%`, top: `${d.y * 100}%` }}
          onError={(e) => { e.currentTarget.style.display = "none" }} />
      ))}
      {rank !== undefined && (
        <span className="absolute top-2 right-2 flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-xs font-bold text-gold backdrop-blur">
          {medal && <span className="text-sm leading-none">{medal}</span>}{fa(rank + 1)}
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pt-10 pb-2.5 text-white">
        <span className="block truncate text-sm font-bold">{t.name}</span>
        <span className="block text-xs text-gold/90">{fa(t.items)} چیدنی</span>
      </span>
    </a>
  )
}

export function PublicPage() {
  const [data, setData] = useState<Data>(SEED)
  useEffect(() => {
    fetch("/api/public-page")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.top?.length) { const un = ([id, name, items, design, dots]: Wire): Tile => ({ id, name, items, design, dots }); setData({ total: d.total, publicCount: d.publicCount, totalItems: d.totalItems ?? 0, itemStats: d.itemStats ?? [], top: d.top.map(un), tiles: d.tiles?.map(un) }) } })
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

      <section className="py-10 text-center">
        <p className="text-gold" aria-hidden>✦ ❦ ✦</p>
        <h1 className="mt-2 text-3xl font-extrabold sm:text-4xl">سفره‌های یلدا</h1>
        <p className="mx-auto mt-3 max-w-md leading-8 text-foreground/75">
          تا الان <b className="text-gold">{fa(data.total)}</b> سفره انداخته شده.
          این‌ها سفره‌هایی‌ان که صاحبشون عمومی‌شون کرده و از طرح‌های خود سایت استفاده می‌کنن.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2 text-sm">
          <span className="rounded-full border border-gold/30 bg-gold/10 px-3.5 py-1.5"><b className="text-gold">{fa(data.publicCount)}</b> سفرهٔ عمومی</span>
          <span className="rounded-full border border-gold/30 bg-gold/10 px-3.5 py-1.5"><b className="text-gold">{fa(data.totalItems)}</b> چیدنی</span>
          <span className="rounded-full border border-gold/30 bg-gold/10 px-3.5 py-1.5">میانگین <b className="text-gold">{data.publicCount ? fa(Math.round(data.totalItems / data.publicCount)) : "۰"}</b> چیدنی در هر سفره</span>
        </div>
      </section>

      <section className="pb-12">
        <PublicCarpet tiles={carpetTiles} demo={!data.tiles?.length} />
        <p className="mt-3 text-center text-sm text-foreground/60">
          هر خونهٔ این فرش یه سفرهٔ عمومیه؛ {fa(data.publicCount)} سفره کنار هم.
        </p>
      </section>

      <section className="pb-12">
        <h2 className="text-xl font-extrabold">آمار چیدنی‌ها</h2>
        <p className="mt-2 text-sm text-foreground/70">
          روی این {fa(data.publicCount)} سفرهٔ عمومی، <b className="text-gold">{fa(data.totalItems)}</b> چیدنی چیده شده
          {data.publicCount > 0 && <>؛ میانگین هر سفره {fa(Math.round(data.totalItems / data.publicCount))} چیدنی</>}.
          از دور چیدنی‌ها مرواریدهای رنگی‌ان و از نزدیک خودِ آیکونشون روی سفره دیده می‌شه.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {data.itemStats.map((st) => {
            const share = data.totalItems ? (st.count / data.totalItems) * 100 : 0
            return (
              <div key={st.kind} className="rounded-2xl border border-foreground/10 bg-gradient-to-b from-foreground/[.05] to-transparent px-3.5 py-3 transition hover:border-gold/40">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-bold">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={itemArtImage(st.kind as ItemKind)} alt="" loading="lazy" className="size-9 shrink-0 object-contain drop-shadow-[0_2px_3px_rgba(0,0,0,.4)]" onError={(e) => { e.currentTarget.style.display = "none" }} />
                    {ITEMS[st.kind as ItemKind] ?? st.kind}
                  </span>
                  <span className="text-sm font-bold text-gold">{fa(st.count)}</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-foreground/10">
                  <div className="h-full rounded-full" style={{ width: `${Math.max(2, share)}%`, background: `linear-gradient(90deg, ${itemColors[st.kind]}88, ${itemColors[st.kind]})` }} />
                </div>
                <p className="mt-1.5 text-xs text-foreground/55">{share.toLocaleString("fa-IR", { maximumFractionDigits: 1 })}٪ از چیدنی‌ها</p>
              </div>
            )
          })}
        </div>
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
