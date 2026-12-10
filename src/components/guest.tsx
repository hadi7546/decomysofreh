"use client"

import { BookOpenIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"

import { ItemArt } from "@/components/art/items"
import { FalView } from "@/components/fal"
import { Board, fa, imageSrc, Placed } from "@/components/sofreh"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerClose, DrawerDescription, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { toastManager } from "@/components/ui/toast"
import { useDesktop } from "@/lib/desktop"
import { ITEMS, LIMITS, type ItemKind, type PublicItem, type Sofreh } from "@/lib/catalog"
import { seal } from "@/lib/e2e"
import type { Ghazal } from "@/lib/hafez"

type Step = "view" | "pick" | "place" | "write" | "done"

export function Guest({ pages: initialPages, mineId: initialMine }: { pages: { sofreh: Sofreh; items: PublicItem[] }[]; mineId: string | null }) {
  const sofreh = initialPages[0].sofreh
  const [pages, setPages] = useState(initialPages)
  const [mineId, setMineId] = useState(initialMine)
  const [step, setStep] = useState<Step>("view")
  const [draft, setDraft] = useState<{ kind: ItemKind; x: number; y: number } | null>(null)
  const [activePage, setActivePage] = useState(Math.max(0, initialPages.length - 1))
  const boardRefs = useRef<(HTMLDivElement | null)[]>([])
  const scroller = useRef<HTMLDivElement>(null)
  const pendingScroll = useRef<string | null>(null)
  const desktop = useDesktop()

  const total = pages.reduce((n, p) => n + p.items.length, 0)

  function moveTo(e: React.PointerEvent, el: HTMLDivElement) {
    const r = el.getBoundingClientRect()
    const clamp = (v: number) => Math.min(0.96, Math.max(0.04, v))
    setDraft((d) => d && { ...d, x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) })
  }

  function onScroll() {
    const el = scroller.current
    if (!el) return
    const box = el.getBoundingClientRect()
    let best = 0
    let bestDist = Infinity
    for (let i = 0; i < el.children.length; i++) {
      const kid = (el.children[i] as HTMLElement).getBoundingClientRect()
      const d = Math.abs(kid.top + kid.height / 2 - (box.top + box.height / 2))
      if (d < bestDist) {
        bestDist = d
        best = i
      }
    }
    setActivePage(best)
  }

  function scrollToPage(i: number, behavior: ScrollBehavior = "smooth") {
    const el = scroller.current
    const kid = el?.children[i] as HTMLElement | undefined
    if (!el || !kid) return
    el.scrollTo({ top: kid.offsetTop - (el.clientHeight - kid.clientHeight) / 2, behavior })
  }

  useEffect(() => {
    // Open on the newest sofreh when there are several pages.
    scrollToPage(initialPages.length - 1, "auto")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!pendingScroll.current) return
    const idx = pages.findIndex((p) => p.sofreh.id === pendingScroll.current)
    if (idx >= 0) {
      scrollToPage(idx)
      pendingScroll.current = null
    }
  }, [pages])

  const placing = step === "place" || step === "write"

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 pt-5 pb-32 lg:pb-10">
      <header className="flex h-10 items-center justify-between">
        <Link href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
          <ItemArt kind="pomegranate" className="size-6" />
          سفره‌مو بچین
        </Link>
      </header>
      <div className="lg:mt-4 lg:grid lg:grid-cols-[24rem_minmax(0,auto)] lg:justify-center lg:items-start lg:gap-12">
      <section className="min-w-0 lg:order-2">
      <h1 className="mt-4 text-2xl leading-[1.6] font-extrabold lg:mt-0 lg:text-3xl">سفره‌ی یلدای {sofreh.name}</h1>
      <p className="mt-1 text-[15px] text-muted-foreground">
        {placing
          ? "بکشش و جایی که دوست داری بذارش."
          : total
            ? fa(total) + " نفر روی این سفره برای " + sofreh.name + " چیزی گذاشتن. اسم‌هاشون رو توی سفره می‌بینی."
            : "هنوز کسی چیزی نذاشته. اولی تو باش."}
      </p>
      <div ref={scroller} onScroll={onScroll} className="mt-6 flex max-h-[min(72dvh,40rem)] snap-y snap-mandatory flex-col gap-6 overflow-y-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {pages.map((p, i) => (
          <div key={p.sofreh.id} className="w-full shrink-0 snap-center">
            <Board
              ref={(el) => {
                boardRefs.current[i] = el
              }}
              design={p.sofreh.design}
              imageSrc={imageSrc(p.sofreh)}
              className={"mx-auto max-w-[380px] lg:w-[min(32rem,calc((100dvh-15rem)*0.75))] lg:max-w-none " + (placing ? "touch-none" : "")}
              onPointerDown={(e) => {
                if (step !== "place") return
                e.currentTarget.setPointerCapture(e.pointerId)
                setActivePage(i)
                moveTo(e, e.currentTarget)
              }}
              onPointerMove={(e) => step === "place" && e.buttons && moveTo(e, e.currentTarget)}
            >
              {p.items.map((it) => (
                <Placed
                  key={it.id}
                  item={it}
                  label={it.guest}
                  aria-label={ITEMS[it.kind] + " از " + it.guest}
                  className={(placing && activePage === i ? "pointer-events-none opacity-60 " : "") + (it.id === mineId ? "rounded-full ring-2 ring-gold ring-offset-4 ring-offset-transparent" : "")}
                />
              ))}
              {draft && placing && activePage === i && (
                <Placed item={draft} tabIndex={-1} className="z-10 cursor-grab rounded-full ring-2 ring-gold ring-offset-4 ring-offset-transparent" aria-label={ITEMS[draft.kind]} />
              )}
            </Board>
          </div>
        ))}
      </div>
      {pages.length > 1 && (
        <div className="mt-3 flex items-center justify-center gap-3 text-sm text-muted-foreground">
          <span className="tabular-nums">
            {fa(activePage + 1)} از {fa(pages.length)}
          </span>
          <span className="flex items-center gap-1.5">
            {pages.map((p, i) => (
              <button key={p.sofreh.id} type="button" aria-label={"صفحهٔ " + fa(i + 1)} onClick={() => scrollToPage(i)} className={"size-2 rounded-full " + (i === activePage ? "bg-gold" : "bg-muted-foreground/30")} />
            ))}
          </span>
        </div>
      )}
      {pages.length > 1 && <p className="mt-1 text-center text-sm text-muted-foreground">برای دیدن صفحه‌های دیگه بالا و پایین برو</p>}

      </section>


      <Drawer open={step === "pick" && !desktop} onOpenChange={(o) => !o && setStep(draft ? "place" : "view")}>
        <DrawerPopup showBar className="mx-auto max-w-md">
          <DrawerHeader>
            <DrawerTitle className="text-xl">چی می‌ذاری؟</DrawerTitle>
          </DrawerHeader>
          <DrawerPanel className="pb-6">
            <ItemGrid
              onPick={(k) => {
                setDraft((d) => ({ kind: k, x: d?.x ?? 0.5, y: d?.y ?? 0.5 }))
                setStep("place")
              }}
            />
          </DrawerPanel>
        </DrawerPopup>
      </Drawer>


      <Drawer open={step === "done" && !desktop} onOpenChange={(o) => !o && (setDraft(null), setStep("view"))}>
        <DrawerPopup showBar className="mx-auto max-w-md">
          <DrawerHeader className="items-center text-center">
            {draft && <ItemArt kind={draft.kind} className="item-shadow mb-2 w-20" />}
            <DrawerTitle className="text-xl">گذاشتی روی سفره‌ی {sofreh.name}</DrawerTitle>
            <DrawerDescription className="text-[15px] leading-7">
              پیامت از غروب ۳۰ آذر، شب یلدا، براش باز می‌شه. حالا نوبت توئه: یه سفره بچین تا دوستات برات هدیه بذارن.
            </DrawerDescription>
          </DrawerHeader>
          <DrawerFooter className="gap-2">
            <Button size="xl" variant="ghost" className="w-full" onClick={() => (setDraft(null), setStep("view"))}>
              دیدن سفره
            </Button>
            <Button size="xl" className="w-full" render={<Link href="/" />}>
              سفره‌ی خودتو بچین
            </Button>
          </DrawerFooter>
        </DrawerPopup>
      </Drawer>
      <aside className="hidden space-y-4 lg:sticky lg:top-8 lg:order-1 lg:block">
        {(step === "pick" || step === "place") && (
          <SidePanel title="چی می‌ذاری؟">
            <ItemGrid onPick={(k) => {
              setDraft((d) => ({ kind: k, x: d?.x ?? 0.5, y: d?.y ?? 0.5 }))
              setStep("place")
            }} />
            {step === "place" && (
              <div className="mt-5 flex gap-2">
                <Button size="xl" className="flex-1" onClick={() => setStep("write")}>
                  همین‌جا خوبه
                </Button>
              </div>
            )}
          </SidePanel>
        )}
        {step === "view" && (
          <SidePanel>
            <Actions mineId={mineId} onPick={() => setStep("pick")} />
          </SidePanel>
        )}
      {draft && (
        <WriteDrawer
          open={step === "write"}
          onOpenChange={(o) => !o && setStep("place")}
          sofreh={sofreh}
          draft={draft}
          inline={desktop}
          onDone={(id, guest, sofrehId) => {
            setPages((ps) => {
              const idx = ps.findIndex((p) => p.sofreh.id === sofrehId)
              if (idx >= 0) return ps.map((p, j) => (j === idx ? { ...p, items: [...p.items, { id, guest, ...draft }] } : p))
              return [...ps, { sofreh: { ...sofreh, id: sofrehId }, items: [{ id, guest, ...draft }] }]
            })
            setMineId(id)
            setStep("done")
            if (pages[activePage]?.sofreh.id !== sofrehId) pendingScroll.current = sofrehId
          }}
        />
      )}
        {desktop && step === "done" && (
          <SidePanel>
            <div className="flex flex-col items-center gap-2 text-center">
              {draft && <ItemArt kind={draft.kind} className="item-shadow mb-2 w-20" />}
              <h2 className="text-xl font-bold">گذاشتی روی سفره‌ی {sofreh.name}</h2>
              <p className="text-[15px] leading-7 text-muted-foreground">پیامت از غروب ۳۰ آذر، شب یلدا، براش باز می‌شه. حالا نوبت توئه: یه سفره بچین تا دوستات برات هدیه بذارن.</p>
              <Button size="xl" variant="ghost" className="mt-2 w-full" onClick={() => (setDraft(null), setStep("view"))}>
                دیدن سفره
              </Button>
              <Button size="xl" className="w-full" render={<Link href="/" />}>
                سفره‌ی خودتو بچین
              </Button>
            </div>
          </SidePanel>
        )}
      </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 bg-background/95 lg:hidden px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-md flex-col gap-2">
          {step === "place" ? (
            <div className="flex gap-2">
              <Button size="xl" className="flex-1" onClick={() => setStep("write")}>
                همین‌جا خوبه
              </Button>
              <Button size="xl" variant="outline" onClick={() => setStep("pick")}>
                عوضش کن
              </Button>
            </div>
          ) : mineId ? (
            <>
              <p className="py-2 text-center text-[15px] text-muted-foreground">تو قبلاً یه هدیه روی این سفره گذاشتی</p>
              <Button variant="link" className="text-muted-foreground" render={<Link href="/" />}>
                سفره‌ی خودتو بچین
              </Button>
            </>
          ) : (
            <>
              <Button size="xl" className="w-full" onClick={() => setStep("pick")}>
                یه هدیه بذار روی سفره
              </Button>
              <Button variant="link" className="text-muted-foreground" render={<Link href="/" />}>
                سفره‌ی خودتو بچین
              </Button>
            </>
          )}
        </div>
      </div>

    </main>
  )
}

function WriteDrawer({
  open,
  onOpenChange,
  sofreh,
  draft,
  onDone,
  inline,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  sofreh: Sofreh
  draft: { kind: ItemKind; x: number; y: number }
  onDone: (id: string, guest: string, sofrehId: string) => void
  inline?: boolean
}) {
  const [guest, setGuest] = useState("")
  const [message, setMessage] = useState("")
  const [fal, setFal] = useState<Ghazal | null>(null)
  const [falOpen, setFalOpen] = useState(false)
  const [busy, setBusy] = useState<"fal" | "send" | null>(null)
  const honey = useRef<HTMLInputElement>(null)

  async function getFal() {
    setBusy("fal")
    const res = await fetch("/api/fal").catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(null)
    if (!res?.ok) return toastManager.add({ title: data?.error ?? "اینترنت قطع شد، دوباره امتحان کن.", type: "error" })
    setFal(data)
    setFalOpen(true)
  }

  async function send(e: React.FormEvent) {
    e.preventDefault()
    setBusy("send")
    const res = await fetch("/api/sofreh/" + sofreh.id + "/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...draft, guest, ...(sofreh.pubKey ? { enc: await seal(sofreh.pubKey, message.trim()) } : { message }), falId: fal?.id ?? null, website: honey.current?.value }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(null)
    if (!res?.ok || !data?.id) return toastManager.add({ title: data?.error ?? "اینترنت قطع شد، دوباره امتحان کن.", type: "error" })
    onDone(data.id, guest.trim(), data.sofrehId ?? sofreh.id)
  }

  const falDrawer = <FalDrawer ghazal={fal} open={falOpen} onOpenChange={setFalOpen} note={"این فال کنار پیامت برای " + sofreh.name + " می‌مونه."} animate />
  if (inline)
    return (
      <>
        {open && (
          <SidePanel>
          <form onSubmit={send} >
            <div className="mb-4 space-y-1">
              <h2 className="text-xl font-bold">یه پیام برای {sofreh.name}</h2>
              <p className="text-sm text-muted-foreground">پیامت تا غروب ۳۰ آذر، شب یلدا، قفله و فقط خود {sofreh.name} می‌خونه‌اش.</p>
            </div>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="guest">اسمت</Label>
                <Input id="guest" required maxLength={LIMITS.name} value={guest} onChange={(e) => setGuest(e.target.value)} className="h-11 text-base" autoComplete="given-name" />
              </div>
              <div className="space-y-2">
                <div className="flex items-baseline justify-between">
                  <Label htmlFor="message">پیامت</Label>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {fa([...message].length)} / {fa(LIMITS.message)}
                  </span>
                </div>
                <Textarea id="message" required maxLength={LIMITS.message} value={message} onChange={(e) => setMessage(e.target.value)} className="min-h-28 text-base leading-7" />
              </div>
              <input ref={honey} tabIndex={-1} autoComplete="off" aria-hidden className="absolute h-0 w-0 opacity-0" />
              {draft.kind !== "divan" ? null : fal ? (
                <div className="flex items-center gap-3 rounded-xl border bg-muted p-3">
                  <ItemArt kind="divan" className="w-10 shrink-0" />
                  <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setFalOpen(true)}>
                    <span className="block text-sm font-bold">فال حافظ برای {sofreh.name}</span>
                    <span className="block truncate text-sm text-muted-foreground">{fal.couplets[0]?.[0]}</span>
                  </button>
                  <Button type="button" variant="ghost" size="icon" aria-label="برداشتن فال" onClick={() => setFal(null)}>
                    <XIcon />
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="outline" size="xl" className="w-full" loading={busy === "fal"} onClick={getFal}>
                  <BookOpenIcon />
                  فال حافظ بگیر
                </Button>
              )}
            </div>

              <Button type="submit" size="xl" className="mt-3 w-full" loading={busy === "send"}>
                بذار روی سفره
              </Button>
          </form>
          </SidePanel>
        )}
        {falDrawer}
      </>
    )
  return (
    <>
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerPopup showBar className="mx-auto max-w-md">
          <form onSubmit={send} className="contents">
            <DrawerHeader>
              <DrawerTitle className="text-xl">یه پیام برای {sofreh.name}</DrawerTitle>
              <DrawerDescription>پیامت تا غروب ۳۰ آذر، شب یلدا، قفله و فقط خود {sofreh.name} می‌خونه‌اش.</DrawerDescription>
            </DrawerHeader>
            <DrawerPanel className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="guest">اسمت</Label>
                <Input id="guest" required maxLength={LIMITS.name} value={guest} onChange={(e) => setGuest(e.target.value)} className="h-11 text-base" autoComplete="given-name" />
              </div>
              <div className="space-y-2">
                <div className="flex items-baseline justify-between">
                  <Label htmlFor="message">پیامت</Label>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {fa([...message].length)} / {fa(LIMITS.message)}
                  </span>
                </div>
                <Textarea id="message" required maxLength={LIMITS.message} value={message} onChange={(e) => setMessage(e.target.value)} className="min-h-28 text-base leading-7" />
              </div>
              <input ref={honey} tabIndex={-1} autoComplete="off" aria-hidden className="absolute h-0 w-0 opacity-0" />
              {draft.kind !== "divan" ? null : fal ? (
                <div className="mb-3 flex items-center gap-3 rounded-xl border bg-muted p-3">
                  <ItemArt kind="divan" className="w-10 shrink-0" />
                  <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setFalOpen(true)}>
                    <span className="block text-sm font-bold">فال حافظ برای {sofreh.name}</span>
                    <span className="block truncate text-sm text-muted-foreground">{fal.couplets[0]?.[0]}</span>
                  </button>
                  <Button type="button" variant="ghost" size="icon" aria-label="برداشتن فال" onClick={() => setFal(null)}>
                    <XIcon />
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="outline" size="xl" className="mb-3 w-full" loading={busy === "fal"} onClick={getFal}>
                  <BookOpenIcon />
                  فال حافظ بگیر
                </Button>
              )}
            </DrawerPanel>
            <DrawerFooter>
              <Button type="submit" size="xl" className="w-full" loading={busy === "send"}>
                بذار روی سفره
              </Button>
            </DrawerFooter>
          </form>
        </DrawerPopup>
      </Drawer>
      {falDrawer}
    </>
  )
}

export function FalDrawer({ ghazal, open, onOpenChange, note, animate }: { ghazal: Ghazal | null; open: boolean; onOpenChange: (o: boolean) => void; note?: string; animate?: boolean }) {
  return (
    <Drawer open={open && !!ghazal} onOpenChange={onOpenChange}>
      <DrawerPopup showBar className="mx-auto max-h-[88dvh] max-w-md lg:max-w-3xl">
        <DrawerHeader className="text-center">
          <DrawerTitle className="text-xl">فال حافظ</DrawerTitle>
          {note && <DrawerDescription>{note}</DrawerDescription>}
        </DrawerHeader>
        <DrawerPanel>{ghazal && <FalView key={ghazal.id + String(open)} ghazal={ghazal} animate={animate} />}</DrawerPanel>
        <DrawerFooter>
          <DrawerClose render={<Button size="xl" variant="secondary" className="w-full" />}>باشه</DrawerClose>
        </DrawerFooter>
      </DrawerPopup>
    </Drawer>
  )
}

function SidePanel({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border bg-card p-5">
      {title && <h2 className="mb-4 text-xl font-bold">{title}</h2>}
      {children}
    </div>
  )
}

function ItemGrid({ onPick }: { onPick: (k: ItemKind) => void }) {
  return (
    <div className="grid grid-cols-3 gap-x-2 gap-y-4">
      {(Object.keys(ITEMS) as ItemKind[]).map((k) => (
        <button
          key={k}
          type="button"
          className="space-y-1 rounded-xl p-1.5 text-center outline-none transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onPick(k)}
        >
          <ItemArt kind={k} className="item-shadow mx-auto block w-14" />
          <span className="block text-xs leading-5 text-foreground/90">{ITEMS[k]}</span>
        </button>
      ))}
    </div>
  )
}

function Actions({ mineId, onPick }: { mineId: string | null; onPick: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      {mineId ? (
        <p className="py-2 text-center text-[15px] text-muted-foreground">تو قبلاً یه هدیه روی این سفره گذاشتی</p>
      ) : (
        <Button size="xl" className="w-full" onClick={onPick}>
          یه هدیه بذار روی سفره
        </Button>
      )}
      <Button variant="link" className="text-muted-foreground" render={<Link href="/" />}>
        سفره‌ی خودتو بچین
      </Button>
    </div>
  )
}
