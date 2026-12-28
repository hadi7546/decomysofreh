"use client"

import { useVisiblePoll } from "@/hooks/use-visible-poll"

import { useEffect, useState, type ComponentType } from "react"

import { AdminSofrehPanel } from "@/components/admin-sofreh-panel"
import { HeaderBrand } from "@/components/header-brand"
import { Logo } from "@/components/logo"
import { SofrehNotFound } from "@/components/sofreh-not-found"
import type { ItemConfigEntry, PaidPrices, PublicItem, Sofreh, SofrehLanguage, ThemeVars } from "@/lib/catalog"

import type { PublicBoardPage } from "./guest/board-requests"

type BoardPayload = { pages: PublicBoardPage[] }
type MinePayload = {
  mineId: string | null
  minePlacedAt: number | null
  mineMoveStartedAt: number | null
  mineGuest?: string | null
  mineHasAudio?: boolean
  mineHasVideo?: boolean
  mineHasFile?: boolean
  unlocked?: boolean
  canPlaceMore?: boolean
  name: string
  language?: SofrehLanguage
  pubKey: string | null
  allowFile: boolean
  allowAudio: boolean
  allowVideo: boolean
  allowPaid?: boolean
  paidFree?: boolean
  prices?: PaidPrices
  itemConfig?: ItemConfigEntry[]
  themeVars: ThemeVars | null
}
type GuestData = {
  etag: string | null
  pages: { sofreh: Sofreh; items: PublicItem[] }[]
  allowFile: boolean
  allowAudio: boolean
  allowVideo: boolean
  allowPaid: boolean
  paidFree: boolean
  prices?: PaidPrices
  itemConfig?: ItemConfigEntry[]
  themeVars?: ThemeVars
  mineId: string | null
  mineMoveStartedAt: number | null
  mineGuest: string | null
  mineHasAudio: boolean
  mineHasVideo: boolean
  mineHasFile: boolean
  unlocked: boolean
  canPlaceMore: boolean
}
type BoardProps = {
  initialETag?: string | null
  pages: { sofreh: Sofreh; items: PublicItem[] }[]
  allowFile?: boolean
  allowAudio?: boolean
  allowVideo?: boolean
  allowPaid?: boolean
  paidFree?: boolean
  prices?: PaidPrices
  itemConfig?: ItemConfigEntry[]
  themeVars?: ThemeVars
  initialMineId: string | null
  initialMineMoveStartedAt: number | null
  initialMineGuest?: string | null
  initialMineHasAudio?: boolean
  initialMineHasVideo?: boolean
  initialMineHasFile?: boolean
  unlocked?: boolean
  canPlaceMore?: boolean
}

// The guest page HTML is a static shell shared by every sofreh; the
// board loads here from the Go API: /items (cached, ETag) for the
// pages and /mine for the per-guest bootstrap. The board component
// itself is a lazy chunk fetched in parallel, so the shell Next
// renders once per board and display name stays tiny and
// never pays for the drawers, art and crypto code. Until data and
// chunk both land, the skeleton holds the board's frame so the page
// never flashes empty.
export function Guest({ id, initialLanguage = "fa" }: { id: string; initialLanguage?: SofrehLanguage }) {
  const [state, setState] = useState<{ kind: "loading" } | { kind: "ready"; data: GuestData } | { kind: "notfound" } | { kind: "error" }>({ kind: "loading" })
  const [Board, setBoard] = useState<ComponentType<BoardProps> | null>(null)
  const [retry, setRetry] = useState(0)
  const language: SofrehLanguage = state.kind === "ready" ? (state.data.pages[0]?.sofreh.language ?? initialLanguage) : initialLanguage
  const en = language === "en"
  // The root shell is Persian RTL (home must not change); an English
  // sofreh flips the document while it is open so portalled drawers
  // and dialogs lay out LTR too, and restores it on the way out.
  useEffect(() => {
    if (!en) return
    const html = document.documentElement
    const prevLang = html.lang
    const prevDir = html.dir
    html.lang = "en"
    html.dir = "ltr"
    return () => {
      html.lang = prevLang
      html.dir = prevDir
    }
  }, [en])
  useEffect(() => {
    let stop = false
    import("@/components/guest")
      .then((m) => !stop && setBoard(() => m.GuestBoard))
      .catch(() => !stop && setState({ kind: "error" }))
    return () => {
      stop = true
    }
  }, [retry])
  useEffect(() => {
    let stop = false
    const controller = new AbortController()
    const signal = controller.signal
    setState({ kind: "loading" })
    Promise.all([fetch("/api/sofreh/" + id + "/items", { signal }), fetch("/api/sofreh/" + id + "/mine", { signal, cache: "no-store" })])
      .then(async ([boardRes, mineRes]) => {
        if (stop) return
        if (boardRes.status === 404 || mineRes.status === 404) return setState({ kind: "notfound" })
        if (!boardRes.ok || !mineRes.ok) return setState({ kind: "error" })
        const board = (await boardRes.json()) as BoardPayload
        const mine = (await mineRes.json()) as MinePayload
        if (stop) return
        if (!Array.isArray(board?.pages) || !board.pages.length) return setState({ kind: "error" })
        setState({
          kind: "ready",
          data: {
            etag: boardRes.headers.get("ETag"),
            pages: board.pages.map((p) => ({
              sofreh: { id: p.id, name: mine.name, design: p.design, image: p.image, pubKey: mine.pubKey, hideNames: p.hideNames, cat: !!p.cat, catPosition: p.catPosition, catMovable: p.catMovable, catX: p.catX, catY: p.catY, snow: !!p.snow, language: mine.language === "en" ? "en" : "fa" },
              items: p.items,
            })),
            allowFile: mine.allowFile,
            allowAudio: mine.allowAudio,
            allowVideo: mine.allowVideo,
            allowPaid: !!mine.allowPaid,
            paidFree: !!mine.paidFree,
            prices: mine.prices,
            itemConfig: mine.itemConfig,
            themeVars: mine.themeVars ?? undefined,
            mineId: mine.mineId,
            mineMoveStartedAt: mine.mineMoveStartedAt ?? null,
            mineGuest: mine.mineGuest ?? null,
            mineHasAudio: !!mine.mineHasAudio,
            mineHasVideo: !!mine.mineHasVideo,
            mineHasFile: !!mine.mineHasFile,
            unlocked: !!mine.unlocked,
            canPlaceMore: !!mine.canPlaceMore,
          },
        })
      })
      .catch(() => !stop && setState({ kind: "error" }))
    return () => {
      stop = true
      controller.abort()
    }
  }, [id, retry])

  // A sofreh page can stay open for hours; without this the picker
  // keeps showing disabled items and old prices from first load.
  // Refetch /mine (no-store) on focus/return and about every three minutes, and
  // push fresh prices/config/allowPaid into the board.
  useVisiblePoll(state.kind === "ready" ? id : null, 180000, async (signal) => {
    const res = await fetch("/api/sofreh/" + id + "/mine", { signal, cache: "no-store" }).catch(() => null)
    if (signal.aborted || !res?.ok) return
    const mine = (await res.json().catch(() => null)) as MinePayload | null
    if (signal.aborted || !mine) return
    setState((s) => (s.kind === "ready" ? { kind: "ready", data: { ...s.data, canPlaceMore: !!mine.canPlaceMore, allowPaid: !!mine.allowPaid, paidFree: !!mine.paidFree, prices: mine.prices, itemConfig: mine.itemConfig, allowFile: mine.allowFile, allowAudio: mine.allowAudio, allowVideo: mine.allowVideo, pages: s.data.pages.map((p) => ({ ...p, sofreh: { ...p.sofreh, language: mine.language === "en" ? ("en" as const) : ("fa" as const) } })) } } : s))
  }, { immediate: false, onFocus: true })

  if (state.kind === "notfound") return <SofrehNotFound />
  if (state.kind === "error")
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <Logo className="size-24" />
        <h1 className="text-xl font-bold">{en ? "The sofreh didn't load" : "سفره بار نشد"}</h1>
        <p className="text-muted-foreground">{en ? "The connection dropped. Try again." : "اینترنت قطع شد، دوباره امتحان کن."}</p>
        <button type="button" onClick={() => setRetry((n) => n + 1)} className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-6 text-sm font-medium text-primary-foreground">
          {en ? "Try again" : "تلاش دوباره"}
        </button>
      </main>
    )
  if (state.kind !== "ready" || !Board) return <GuestSkeleton en={en} />
  const d = state.data
  return (
    <>
      <Board key={id} pages={d.pages} initialETag={d.etag} allowFile={d.allowFile} allowAudio={d.allowAudio} allowVideo={d.allowVideo} allowPaid={d.allowPaid} paidFree={d.paidFree} prices={d.prices} itemConfig={d.itemConfig} themeVars={d.themeVars} initialMineId={d.mineId} initialMineMoveStartedAt={d.mineMoveStartedAt} initialMineGuest={d.mineGuest} initialMineHasAudio={d.mineHasAudio} initialMineHasVideo={d.mineHasVideo} initialMineHasFile={d.mineHasFile} unlocked={d.unlocked} canPlaceMore={d.canPlaceMore} />
      {d.canPlaceMore && <AdminSofrehPanel id={id} />}
    </>
  )
}

function DonateLink({ compact = false, en = false }: { compact?: boolean; en?: boolean }) {
  return (
    <a
      href="https://daramet.com/decomysofreh"
      target="_blank"
      rel="noopener noreferrer"
      className={compact ? "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-gold/50 bg-gold/10 px-3 text-sm font-medium text-gold hover:bg-gold/20" : "flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-gold/50 bg-gold/10 text-sm font-medium text-gold hover:bg-gold/20"}
    >
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-5" aria-hidden="true">
        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
      </svg>
      {en ? "Donate to the site" : "دونیت به سایت"}
    </a>
  )
}

// Same frame as the loaded page (header, title, board, donate, bottom
// bar) with the carpet replaced by a quiet placeholder, so first
// paint is the page's shape and nothing jumps when the board lands.
function GuestSkeleton({ en = false }: { en?: boolean }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 pt-5 pb-32 lg:pb-10" aria-busy="true">
      <header className="flex h-10 items-center justify-between gap-3">
        <HeaderBrand englishName={en ? "DecoMySofreh" : undefined} />
        <DonateLink compact en={en} />
      </header>
      <div className="lg:mt-4 lg:grid lg:grid-cols-[24rem_minmax(0,auto)] lg:justify-center lg:items-start lg:gap-12">
        <section className="min-w-0 lg:order-2">
          <div className="mt-4 h-9 w-56 animate-pulse rounded-lg bg-foreground/10 lg:mt-0" />
          <div className="mt-2 h-5 w-72 max-w-full animate-pulse rounded-lg bg-foreground/10" />
          <div className="mt-6">
            <div className="relative mx-auto aspect-[3/4] w-full max-w-[380px] animate-pulse overflow-hidden rounded-[3px] border-2 border-gold/40 bg-gradient-to-b from-[#7e1620]/70 via-[#a61e2a]/40 to-[#7e1620]/70 shadow-[0_28px_50px_-18px_rgb(0_0_0/85%)] lg:w-[min(32rem,calc((100dvh-15rem)*0.75))] lg:max-w-none" />
          </div>
        </section>
        <aside className="hidden space-y-4 lg:sticky lg:top-8 lg:order-1 lg:block">
          <div className="h-36 animate-pulse rounded-2xl border bg-card" />
        </aside>
      </div>
      <div className="fixed inset-x-0 bottom-0 bg-background/95 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] lg:hidden">
        <div className="mx-auto h-11 max-w-md" aria-hidden />
      </div>
    </main>
  )
}
