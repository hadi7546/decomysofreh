"use client"

import { BoardRequestsContext, useBoardSync } from "./guest/use-board-sync"
import { MoveCountdown, useMoveWindow } from "./guest/move-countdown"
import { AlertTriangleIcon, CheckCircle2Icon, LoaderCircleIcon, Trash2Icon } from "lucide-react"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { ItemArt } from "@/components/art/items"
import { HeaderBrand } from "@/components/header-brand"
import { SnowOverlay } from "@/components/snow"
import { WalkingCat } from "./walking-cat"
import { Board, fa, imageSrc, Placed, ThemeBackdrop } from "@/components/sofreh"
import { ThemeVarsProvider } from "@/components/theme-context"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerDescription, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"
import { toastManager } from "@/components/ui/toast"
import { useDesktop } from "@/lib/desktop"
import { openDaramet } from "@/lib/daramet-open"
import { ITEMS, ITEMS_EN, PAID_ITEMS, type ItemConfigEntry, type ItemKind, type PaidPrices, type Sofreh, type ThemeVars } from "@/lib/catalog"
import { MOVE_WINDOW_MS } from "@/lib/config"
import { nearestFreeSpot, overlaps } from "@/lib/placement"
import { Actions, DeleteMineConfirm, DonateButton, QuietMineActions } from "./guest/actions"
import type { BoardPage } from "./guest/board-requests"
import { EditLetter } from "./guest/edit-letter"
import { ItemGrid } from "./guest/item-picker"
import { LangCtx } from "./guest/language"
import { SidePanel } from "./guest/side-panel"
import { clearSavedLetter, clearSavedPayOrder, readSavedPayOrder, writeSavedPayOrder } from "./guest/storage"
import { WriteDrawer } from "./guest/write-drawer"

type Step = "view" | "pick" | "place" | "write" | "done" | "move"

export type GuestBoardProps = {
  pages: BoardPage[]
  initialETag?: string | null
  allowFile?: boolean
  allowVideo?: boolean
  allowAudio?: boolean
  allowPaid?: boolean
  paidFree?: boolean
  prices?: PaidPrices
  itemConfig?: ItemConfigEntry[]
  themeVars?: ThemeVars
  initialMineId: string | null
  initialMineMoveStartedAt: number | null
  initialMineGuest?: string | null
  initialMineHasVideo?: boolean
  initialMineHasAudio?: boolean
  initialMineHasFile?: boolean
  unlocked?: boolean
  canPlaceMore?: boolean
}

export function GuestBoard({ pages: initialPages, initialETag, allowFile, allowVideo, allowAudio, allowPaid, paidFree, prices, itemConfig, themeVars, initialMineId, initialMineMoveStartedAt, initialMineGuest, initialMineHasVideo, initialMineHasAudio, initialMineHasFile, unlocked: lettersUnlocked, canPlaceMore }: GuestBoardProps) {
  const sofreh = initialPages[0].sofreh
  const en = sofreh.language === "en"
  const t = (faText: string, enText: string) => (en ? enText : faText)
  const num = (n: number) => (en ? n.toLocaleString("en-US") : fa(n))
  const err = (serverError: string | undefined, faText: string, enText: string) => (en ? enText : (serverError ?? faText))
  // The server sends the effective prices; PAID_ITEMS is only the
  // fallback for a page rendered before the admin changed them.
  const paidPrices = prices ?? PAID_ITEMS
  // Admin-editable catalog (name/enabled/order/custom art) from /mine;
  // ITEMS stays the fallback for a page rendered without it.
  const configOf = (k: ItemKind) => itemConfig?.find((e) => e.kind === k)
  const nameOf = (k: ItemKind) => (en ? ITEMS_EN[k] : (configOf(k)?.name ?? ITEMS[k]))
  const artRevOf = (k: ItemKind) => configOf(k)?.artRev
  // «سفره خودتو بنداز» carries this sofreh as the referral source, so the
  // admin can see which sofrehs bring new ones (first page id = logical id)
  const createHref = "/?from=" + sofreh.id
  // Whose gift is mine comes with the bootstrap (/mine), so the call
  // to action is right from the first loaded paint.
  const [mineId, setMineId] = useState<string | null>(initialMineId)
  // The 60s move window starts when the guest presses «جابه‌جاش کن»,
  // not at placement; null means the timer has not started yet.
  const [mineMoveStartedAt, setMineMoveStartedAt] = useState<number | null>(initialMineMoveStartedAt)
  const [doneDelete, setDoneDelete] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [mineGuest, setMineGuest] = useState<string | null>(initialMineGuest ?? null)
  const [mineHasAudio, setMineHasAudio] = useState(!!initialMineHasAudio)
  const [mineHasVideo, setMineHasVideo] = useState(!!initialMineHasVideo)
  const [mineHasFile, setMineHasFile] = useState(!!initialMineHasFile)
  const [letterExpanded, setLetterExpanded] = useState(false)
  const [moveStarting, setMoveStarting] = useState(false)
  const [step, setStep] = useState<Step>("view")
  const [draft, setDraft] = useState<{ kind: ItemKind; x: number; y: number } | null>(null)
  const [payKind, setPayKind] = useState<ItemKind | null>(null)
  const [payOrder, setPayOrder] = useState<{ id: string; code: string; amount: number; token: string; darametUrl?: string; channel?: "donation" | "plus"; productUrl?: string } | null>(null)
  const [claimRef, setClaimRef] = useState("")
  const [claimEmail, setClaimEmail] = useState("")
  const [payBusy, setPayBusy] = useState(false)
  const [paySheetOpen, setPaySheetOpen] = useState(false)
  const [payConfirmOpen, setPayConfirmOpen] = useState(false)
  const [payConfirmChecked, setPayConfirmChecked] = useState(false)
  // Live payment status, shown on the sofreh page itself the moment
  // the guest presses «پرداخت کردم» (not only inside the sheet/toast).
  const [payStatus, setPayStatus] = useState<"idle" | "checking" | "verified" | "pending" | "mismatch" | "error">("idle")
  const [payChecks, setPayChecks] = useState(0)
  const claimRun = useRef(0)
  const [unlocked, setUnlocked] = useState<Partial<Record<ItemKind, { id: string; token: string }>>>({})
  const [movePos, setMovePos] = useState<{ x: number; y: number } | null>(null)
  const [moveBusy, setMoveBusy] = useState(false)
  const [nudging, setNudging] = useState(false)
  const lastNudgeToast = useRef(0)
  const desktop = useDesktop()
  const sidePanel = useRef<HTMLElement>(null)
  const restorePickerFocus = useRef(false)
  useEffect(() => {
    if (!desktop) return
    if (step === "pick") sidePanel.current?.querySelector<HTMLButtonElement>("[data-picker-item]")?.focus({ preventScroll: true })
    if (step !== "pick" && restorePickerFocus.current) {
      restorePickerFocus.current = false
      sidePanel.current?.querySelector<HTMLButtonElement>("[data-open-picker]")?.focus({ preventScroll: true })
    }
  }, [desktop, step])
  const stack = useRef<HTMLDivElement>(null)
  const mineBoardRef = useRef<HTMLDivElement>(null)
  // Admin gift link (?gift=<token>): one paid item, placed free on this sofreh.
  const [gift, setGift] = useState<{ token: string; kind: ItemKind } | null>(null)
  const [giftNote, setGiftNote] = useState<string | null>(null)
  // Dynamic gift link issued after a verified purchase.
  const [giftLink, setGiftLink] = useState<string | null>(null)
  const [giftLinkBusy, setGiftLinkBusy] = useState(false)
  const [showManualClaim, setShowManualClaim] = useState(false)
  const [autoWaitSec, setAutoWaitSec] = useState(0)

  const editing = step === "pick" || step === "place" || step === "write" || step === "move"
  const { pages, setPages, requests } = useBoardSync(initialPages, initialETag ?? null, editing)
  const total = pages.reduce((n, p) => n + p.items.length, 0)
  const { deadline: moveDeadline, expired: moveExpired } = useMoveWindow(mineMoveStartedAt)
  const canMove = mineId != null && !moveExpired

  useEffect(() => {
    if (!canMove && step === "move") {
      setMovePos(null)
      setStep("view")
    }
  }, [canMove, step])

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("gift")
    if (!token) return
    if (en) return setGiftNote("Paid items are not available on this sofreh.")
    let stop = false
    fetch("/api/gift/" + encodeURIComponent(token))
      .then(async (res) => {
        const d = await res.json().catch(() => null)
        if (stop) return
        if (!res.ok || !d?.kind) return setGiftNote(err(d?.error, "این لینک هدیه معتبر نیست.", "This gift link is not valid."))
        if (d.status === "used") return setGiftNote(t("این هدیه قبلاً روی یه سفره چیده شده.", "This gift was already placed on a sofreh."))
        if (d.status === "revoked") return setGiftNote(t("این لینک هدیه لغو شده.", "This gift link was cancelled."))
        if (d.status === "expired") return setGiftNote(t("مهلت این لینک هدیه تموم شده.", "This gift link has expired."))
        if (d.kind === "snow" || d.kind === "cat") return setGiftNote(t("این هدیه یه آراستنیه؛ از لینک هدیه فعالش کن.", "This gift is a decoration; activate it from the gift link."))
        setGift({ token, kind: d.kind as ItemKind })
        setPaySheetOpen(false)
        setDraft({ kind: d.kind as ItemKind, x: 0.5, y: 0.5 })
        setStep("place")
      })
      .catch(() => !stop && setGiftNote(t("اینترنت قطع شد، دوباره امتحان کن.", "The connection dropped. Try again.")))
    return () => {
      stop = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sofreh.id])

  // Phone browsers often drop the page while the guest is on Daramet,
  // so the code lives in localStorage and is reused when they come back.
  useEffect(() => {
    // Paid items are off on an English sofreh: never resume a saved
    // payment there (it stays saved if the owner switches back).
    if (en) return
    if (new URLSearchParams(window.location.search).get("gift")) return
    const saved = readSavedPayOrder(sofreh.id)
    if (!saved || unlocked[saved.kind]) return
    if (saved.channel === "plus" && !saved.verified) { clearSavedPayOrder(sofreh.id); return }
    // A verified payment must survive the reload that phones do when
    // the guest comes back to the sofreh. Keep the unlock until it is placed.
    if (saved.verified) {
      setUnlocked((u) => ({ ...u, [saved.kind]: { id: saved.id, token: saved.token } }))
      setDraft((d) => ({ kind: saved.kind, x: d?.x ?? 0.5, y: d?.y ?? 0.5 }))
      setStep("place")
      setPaySheetOpen(false)
      setPayOrder(null)
      return
    }
    setPayKind(saved.kind)
    setPayOrder({ id: saved.id, code: saved.code, amount: saved.amount, token: saved.token, darametUrl: saved.darametUrl, channel: saved.channel, productUrl: saved.productUrl })
    // Only reopen on its own for someone who actually went to Daramet
    // and has not closed the sheet since; an unpaid item they passed
    // on must not greet them with the sheet on every visit. Picking
    // the item again reopens it, and background polling still unlocks
    // it if the payment lands.
    setPaySheetOpen(!!saved.payClicked && !saved.dismissed)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sofreh.id])

  async function pickItem(k: ItemKind) {
    if (gift) return
    if (en && paidPrices[k]) return
    if (paidPrices[k] && !unlocked[k] && !paidFree) {
      const saved = readSavedPayOrder(sofreh.id)
      // Saved order from before a price change / disable: never resume
      // it at the old price; start fresh at the current config.
      if (saved && saved.kind === k && !saved.verified && (saved.channel === "plus" || saved.amount !== paidPrices[k] || configOf(k)?.enabled === false)) {
        clearSavedPayOrder(sofreh.id)
        toastManager.add({ title: t("قیمت یا وضعیت این چیدنی عوض شده؛ دوباره انتخابش کن.", "The price or availability of this item changed. Pick it again."), type: "error" })
      } else if (saved && saved.kind === k) {
        if (saved.verified) {
          setUnlocked((u) => ({ ...u, [k]: { id: saved.id, token: saved.token } }))
          setDraft((d) => ({ kind: k, x: d?.x ?? 0.5, y: d?.y ?? 0.5 }))
          setStep("place")
          return
        }
        writeSavedPayOrder(sofreh.id, { ...saved, dismissed: false })
        setPayKind(k)
        setPaySheetOpen(true)
        setPayStatus("idle")
        setPayOrder({ id: saved.id, code: saved.code, amount: saved.amount, token: saved.token, darametUrl: saved.darametUrl, channel: saved.channel, productUrl: saved.productUrl })
        setPayBusy(false)
        return
      }
      setPayKind(k)
      setPaySheetOpen(true)
      setPayStatus("idle")
      setPayOrder(null)
      setPayBusy(true)
      // Normal Daramet donation with a unique code (Hadi's call
      // 2026-12-17); Plus products stay untouched in Daramet.
      const res = await fetch("/api/sofreh/" + sofreh.id + "/paid-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: k, expectedAmount: paidPrices[k] }),
      }).catch(() => null)
      const data = await res?.json().catch(() => null)
      setPayBusy(false)
      if (!res?.ok || !data?.order) {
        setPayKind(null)
        setPaySheetOpen(false)
        return toastManager.add({ title: err(data?.error, "اینترنت قطع شد، دوباره امتحان کن.", "The connection dropped. Try again."), type: "error" })
      }
      const created = { id: data.order.id, code: data.order.code, amount: data.order.amount, token: data.token, darametUrl: data.darametUrl, channel: "donation" as const }
      setPayOrder(created)
      writeSavedPayOrder(sofreh.id, { kind: k, ...created })
      return
    }
    setDraft((d) => ({ kind: k, x: d?.x ?? 0.5, y: d?.y ?? 0.5 }))
    setStep("place")
  }

  // While a paid order is waiting, check Daramet every 5s in the
  // background. If the donation is there, unlock and go to placing
  // even when the guest never pressed the check button.
  useEffect(() => {
    if (!payOrder || !payKind || paidFree || unlocked[payKind]) return
    const kind = payKind
    const order = payOrder
    let stop = false
    const check = async () => {
      if (stop) return
      const res = await fetch("/api/paid-order/" + order.id + "/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // background: verify only; never marks the order "claimed".
        body: JSON.stringify({ token: order.token, background: true }),
      }).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (stop || !res?.ok) return
      if (data?.status === "used") {
        stop = true
        clearSavedPayOrder(sofreh.id)
        setPaySheetOpen(false)
        setPayOrder(null)
        return
      }
      if (data?.status !== "verified") return
      stop = true
      claimRun.current++
      setPayBusy(false)
      onPaidVerified(kind, order, data?.giftLink)
    }
    // Backoff polling: 3s,5s,8s,13s,21s then 30s. Server-side
    // Daramet traffic stays under its own 25/min gate regardless.
    let delay = 6000
    let timer: ReturnType<typeof setTimeout>
    const loop = async () => {
      if (stop) return
      if (!document.hidden) await check()
      if (stop) return
      setAutoWaitSec((v) => v + Math.round(delay / 1000))
      timer = setTimeout(loop, delay)
      delay = Math.min(30000, Math.round(delay * 1.6))
    }
    timer = setTimeout(loop, 800)
    const onVis = () => { if (!document.hidden) void check() }
    document.addEventListener("visibilitychange", onVis)
    window.addEventListener("focus", onVis)
    return () => {
      stop = true
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVis)
      window.removeEventListener("focus", onVis)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payOrder?.id, payKind, paidFree])

  // Verified purchase: keep the sheet open and hand the buyer
  // their dynamic single-use gift link (copy/share), or let them
  // place it themselves right away.
  function onPaidVerified(kind: ItemKind, order: { id: string; code: string; amount: number; token: string; channel?: "plus" | "donation"; productUrl?: string }, link?: string) {
    writeSavedPayOrder(sofreh.id, { kind, id: order.id, code: order.code, amount: order.amount, token: order.token, channel: order.channel, productUrl: order.productUrl, verified: true })
    setPayStatus("verified")
    setUnlocked((u) => ({ ...u, [kind]: { id: order.id, token: order.token } }))
    if (link) setGiftLink(window.location.origin + link)
    setPaySheetOpen(true)
    toastManager.add({ title: t("پرداختت تأیید شد، لینک گیفتت آماده‌ست.", "Payment confirmed. Your gift link is ready."), type: "success" })
  }

  async function fetchGiftLink() {
    if (!payOrder || giftLinkBusy) return
    setGiftLinkBusy(true)
    const res = await fetch("/api/gift-orders/" + payOrder.id + "/gift-link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: payOrder.token }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setGiftLinkBusy(false)
    if (res?.ok && data?.giftLink) setGiftLink(window.location.origin + data.giftLink)
    else toastManager.add({ title: err(data?.error, "لینک گیفت ساخته نشد، دوباره امتحان کن.", "The gift link could not be made. Try again."), type: "error" })
  }

  async function claimPaid() {
    if (!payKind || !payOrder || payBusy) return
    const kind = payKind
    const order = payOrder
    const run = ++claimRun.current
    // Keep the sheet open so this same button can turn into the checking state.
    setPayBusy(true)
    setPayStatus("checking")
    setPayChecks(0)
    let lastReason = ""
    // Instant first check, then a few fast retries (~10s total) so the
    // button comes back quickly; background polling keeps watching and
    // the guest can tap check again any time.
    for (let attempt = 0; attempt < 3; attempt++) {
      if (claimRun.current !== run) return
      setPayChecks(attempt + 1)
      const res = await fetch("/api/paid-order/" + order.id + "/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: order.token }),
      }).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (claimRun.current !== run) return
      if (res?.ok && data?.status === "verified") {
        setPayBusy(false)
        onPaidVerified(kind, order, data?.giftLink)
        return
      }
      if (res?.status !== 202) {
        lastReason = data?.error ?? ""
        break
      }
      lastReason = data?.reason ?? ""
      if (lastReason === "amount_mismatch") setPayStatus("mismatch")
      else if (lastReason === "daramet_error") setPayStatus("error")
      else setPayStatus("checking")
      if (attempt < 2) await new Promise((r) => setTimeout(r, typeof data?.retryAfterMs === "number" ? data.retryAfterMs : 1200))
    }
    if (claimRun.current !== run) return
    setPayBusy(false)
    setPayStatus(lastReason === "amount_mismatch" ? "mismatch" : lastReason === "daramet_error" ? "error" : "pending")
  }

  function posFrom(e: React.PointerEvent, el: HTMLDivElement) {
    const r = el.getBoundingClientRect()
    const clamp = (v: number) => Math.min(0.96, Math.max(0.04, v))
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }
  }

  function moveTo(e: React.PointerEvent, el: HTMLDivElement) {
    const p = posFrom(e, el)
    setDraft((d) => d && { ...d, ...p })
  }

  function moveOwnTo(e: React.PointerEvent, el: HTMLDivElement) {
    setMovePos(posFrom(e, el))
  }

  function nudgeToast() {
    if (Date.now() - lastNudgeToast.current < 10_000) return
    lastNudgeToast.current = Date.now()
    toastManager.add({ title: t("اونجا جا نبود، یه کم جابه‌جاش کردم.", "There was no room there, so I nudged it a little."), type: "info" })
  }

  // dropped on an occupied spot: slide to the nearest free one (the server
  // re-checks on submit, so simultaneous placements cannot stack either)
  function nudgeDraft(pos?: { x: number; y: number }) {
    const from = pos ?? draft
    if (!from) return
    const spot = nearestFreeSpot(from.x, from.y, pages[pages.length - 1]?.items ?? [])
    setDraft((d) => d && { ...d, x: spot.x, y: spot.y })
    if (spot.nudged) {
      setNudging(true)
      setTimeout(() => setNudging(false), 400)
      nudgeToast()
    }
  }

  function nudgeMove(pos?: { x: number; y: number }) {
    const from = pos ?? movePos
    if (!from) return null
    const minePage = pages.find((p) => p.items.some((it) => it.id === mineId))
    const spot = nearestFreeSpot(from.x, from.y, minePage?.items ?? [], mineId)
    setMovePos({ x: spot.x, y: spot.y })
    if (spot.nudged) {
      setNudging(true)
      setTimeout(() => setNudging(false), 400)
      nudgeToast()
    }
    return spot
  }

  function goWrite() {
    nudgeDraft()
    setStep("write")
  }

  async function startMove() {
    const mine = pages.flatMap((p) => p.items).find((it) => it.id === mineId)
    if (!mine || !mineId || !canMove || (moveDeadline != null && moveDeadline <= Date.now()) || moveStarting || moveBusy) return
    if (mineMoveStartedAt == null) {
      // First press starts the timer on the server; the stamp it returns
      // is the one the move route enforces.
      const mutation = requests.beginMutation()
      if (!mutation) return
      try {
        setMoveStarting(true)
        const res = await fetch("/api/item/" + mineId + "/move-start", { method: "POST", signal: mutation.signal }).catch(() => null)
        const data = await res?.json().catch(() => null)
        if (mutation.signal.aborted) return
        if (res?.ok && typeof data?.moveStartedAt === "number") setMineMoveStartedAt(data.moveStartedAt)
        else if (res?.status === 404) setMineMoveStartedAt(Date.now()) // backend from before move-start; placement window still applies there
        else {
          if (res?.status === 410) setMineMoveStartedAt(Date.now() - MOVE_WINDOW_MS)
          return toastManager.add({ title: err(data?.error, "اینترنت قطع شد، دوباره امتحان کن.", "The connection dropped. Try again."), type: "error" })
        }
      } finally {
        mutation.finish()
        if (!mutation.signal.aborted) setMoveStarting(false)
      }
    }
    setDoneDelete(false)
    setDraft(null)
    setMovePos({ x: mine.x, y: mine.y })
    setStep("move")
    mineBoardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  function cancelMove() {
    if (moveBusy) return
    setMovePos(null)
    setStep("view")
  }

  // Take back my own gift: the server erases it (letter, voice,
  // attachment) and frees the one-per-guest slot, so I can place again.
  function onMineDeleted() {
    if (mineId) clearSavedLetter(mineId)
    setPages((ps) => ps.map((p) => ({ ...p, items: p.items.filter((it) => it.id !== mineId) })))
    setMineId(null)
    setMineMoveStartedAt(null)
    setDoneDelete(false)
    setDraft(null)
    setMovePos(null)
    setStep("view")
  }

  async function confirmMove() {
    if (!mineId || !movePos || moveBusy) return
    const mutation = requests.beginMutation()
    if (!mutation) return
    const spot = nudgeMove() ?? movePos
    try {
      setMoveBusy(true)
      const res = await fetch("/api/item/" + mineId, {
        method: "PATCH",
        signal: mutation.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ x: spot.x, y: spot.y }),
      }).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (mutation.signal.aborted) return
      if (!res?.ok || typeof data?.x !== "number" || typeof data?.y !== "number") {
        setMovePos(null)
        setStep((current) => current === "move" ? "view" : current)
        return toastManager.add({ title: err(data?.error, "اینترنت قطع شد، دوباره امتحان کن.", "The connection dropped. Try again."), type: "error" })
      }
      setPages((ps) => ps.map((p) => ({ ...p, items: p.items.map((it) => (it.id === mineId ? { ...it, x: data.x, y: data.y } : it)) })))
      setMovePos(null)
      setStep((current) => current === "move" ? "view" : current)
    } finally {
      mutation.finish()
      if (!mutation.signal.aborted) setMoveBusy(false)
    }
  }

  const draftOverlap = draft ? overlaps(draft.x, draft.y, pages[pages.length - 1]?.items ?? []) : false
  const moveOverlap = movePos ? overlaps(movePos.x, movePos.y, pages.find((p) => p.items.some((it) => it.id === mineId))?.items ?? [], mineId) : false
  const placing = step === "place" || step === "write"
  const moving = step === "move"
  const dragging = placing || moving
  // Newest sofreh is the last page; it is shown first and is the only one you can place on.
  const newestId = pages[pages.length - 1]?.sofreh.id

  useEffect(() => {
    // The newest sofreh sits at the top; bring it into view when placement starts.
    if (step === "place") {
      setLetterExpanded(false)
      stack.current?.scrollIntoView({ behavior: "smooth", block: "start" })
    }
  }, [step])

  return (
    <LangCtx.Provider value={en}>
    <BoardRequestsContext.Provider value={requests}>
    <ThemeVarsProvider vars={themeVars}>
    <main className={"mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 pt-5 pb-32 lg:pb-10" + (themeVars ? " isolate" : "")} style={themeVars as React.CSSProperties}>
      {themeVars && <ThemeBackdrop />}
      {pages[0]?.sofreh.snow && <SnowOverlay />}
      {pages[0]?.sofreh.cat && step === "view" && <WalkingCat label={t("نوازش گربه", "Pet the cat")} position={pages[0]?.sofreh.catPosition} movable={pages[0]?.sofreh.catMovable ?? true} point={pages[0]?.sofreh.catX != null && pages[0]?.sofreh.catY != null ? { x: pages[0].sofreh.catX, y: pages[0].sofreh.catY } : null} />}
      <header className="flex h-10 items-center justify-between gap-3">
        <HeaderBrand englishName={en ? "DecoMySofreh" : undefined} />
        <DonateButton compact />
      </header>
      <div className="lg:mt-4 lg:grid lg:grid-cols-[24rem_minmax(0,auto)] lg:justify-center lg:items-start lg:gap-12">
      <section className="min-w-0 lg:order-2">
      <h1 className="mt-4 text-2xl leading-[1.6] font-extrabold lg:mt-0 lg:text-3xl">{en ? sofreh.name + "'s Yalda sofreh" : "سفره‌ی یلدای " + sofreh.name}</h1>
      <p className="mt-1 text-[15px] text-muted-foreground">
        {dragging
          ? t("بکشش و جایی که دوست داری بذارش.", "Drag it and put it where you like.")
          : total
            ? en
              ? num(total) + (total === 1 ? " person" : " people") + " set this sofreh for " + sofreh.name + "." + (pages[0].sofreh.hideNames ? "" : " Their names are on the sofreh.")
              : fa(total) + " نفر این سفره رو برای " + sofreh.name + " چیدن." + (pages[0].sofreh.hideNames ? "" : " اسم‌هاشون رو توی سفره می‌بینی.")
            : t("هنوز کسی چیزی نچیده. اولی تو باش.", "No one has placed anything yet. Be the first.")}
      </p>
      {(gift || giftNote) && (
        <div role="status" className="mx-auto mt-4 flex max-w-[380px] items-center gap-3 rounded-2xl border border-gold/40 bg-gold/10 p-4 text-[15px] leading-7 lg:max-w-none">
          {gift && <ItemArt kind={gift.kind} artRev={artRevOf(gift.kind)} className="size-10 shrink-0" />}
          <div className="min-w-0 flex-1">
            {gift ? (
              <>
                <p className="font-bold">{en ? "You got a " + nameOf(gift.kind) + " as a gift 🎁" : "یه " + nameOf(gift.kind) + " هدیه گرفتی 🎁"}</p>
                <p className="text-muted-foreground">{t("بکشش و جایی که دوست داری رو این سفره بذارش. لازم نیست پولی بدی.", "Drag it onto this sofreh, wherever you like. It is free.")}</p>
              </>
            ) : (
              <p className="font-bold">{giftNote}</p>
            )}
          </div>
        </div>
      )}
      {payStatus !== "idle" && payKind && !paySheetOpen && (
        <div
          role="status"
          aria-live="polite"
          className={
            "mx-auto mt-4 flex max-w-[380px] items-start gap-3 rounded-2xl border p-4 text-[15px] leading-7 lg:max-w-none " +
            (payStatus === "verified"
              ? "border-emerald-500/40 bg-emerald-500/10"
              : payStatus === "checking"
                ? "border-gold/40 bg-gold/10"
                : "border-amber-500/40 bg-amber-500/10")
          }
        >
          {payStatus === "verified" ? (
            <CheckCircle2Icon className="mt-1 size-5 shrink-0 text-emerald-400" />
          ) : payStatus === "checking" ? (
            <LoaderCircleIcon className="mt-1 size-5 shrink-0 animate-spin text-gold" />
          ) : (
            <AlertTriangleIcon className="mt-1 size-5 shrink-0 text-amber-400" />
          )}
          <div className="min-w-0 flex-1">
            <p className="font-bold">
              {payStatus === "verified"
                ? t("پرداختت تأیید شد", "Your payment is confirmed")
                : payStatus === "checking"
                  ? t("دارم پرداختت رو همین الان چک می‌کنم…", "Checking your payment right now…")
                  : payStatus === "mismatch"
                    ? t("کدت رو پیدا کردم، ولی مبلغش درست نیست", "I found your code, but the amount is not right")
                    : payStatus === "error"
                      ? t("دارمت الان جواب نمی‌ده", "Daramet is not answering right now")
                      : t("پرداختت هنوز تو دارمت دیده نشد", "Your payment has not shown up in Daramet yet")}
            </p>
            <p className="text-muted-foreground">
              {payStatus === "verified"
                ? nameOf(payKind) + t(" باز شد؛ جاش رو رو سفره انتخاب کن.", " is unlocked. Choose its spot on the sofreh.")
                : payStatus === "checking"
                  ? t("چند ثانیه صبر کن، خودم دوباره چک می‌کنم.", "Wait a few seconds, I will check again.") + (payChecks > 1 ? t(" (چک ", " (check ") + num(payChecks) + ")" : "")
                  : payStatus === "mismatch"
                    ? en
                      ? "The amount must be exactly " + num(paidPrices[payKind] ?? 0) + " Toman, with the code " + (payOrder?.code ?? "") + " in the donation message."
                      : "مبلغ دقیقاً " + fa(paidPrices[payKind] ?? 0) + " تومان و کد " + (payOrder?.code ?? "") + " تو پیام دونیت باید باشه."
                    : en
                      ? "Did you write the code " + (payOrder?.code ?? "") + " in the donation message? Check again."
                      : "کد " + (payOrder?.code ?? "") + " رو تو پیام دونیت نوشتی؟ دوباره چک کن."}
            </p>
            {payStatus !== "verified" && !payBusy && (
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" onClick={claimPaid}>{t("دوباره چک کن", "Check again")}</Button>
                <Button size="sm" variant="outline" onClick={() => setPaySheetOpen(true)}>{t("کد و لینک پرداخت", "Payment code and link")}</Button>
                <Button size="sm" variant="ghost" onClick={() => { claimRun.current++; setPayStatus("idle"); setPayKind(null); setPayOrder(null) }}>{t("بیخیال", "Never mind")}</Button>
              </div>
            )}
          </div>
        </div>
      )}
      <div ref={stack} className="mt-6 space-y-10">
        {[...pages].reverse().map((p, i) => {
          const newest = p.sofreh.id === newestId
          const hasMine = p.items.some((it) => it.id === mineId)
          const n = pages.length - i
          return (
            <div key={p.sofreh.id} ref={hasMine ? mineBoardRef : undefined} className="space-y-2">
              {pages.length > 1 && (
                <p className={"text-center text-sm " + (newest ? "font-bold text-gold" : "text-muted-foreground")}>
                  {newest ? t("آخرین سفره", "Latest sofreh") : en ? "Sofreh " + num(n) + " of " + num(pages.length) : "سفرهٔ " + fa(n) + " از " + fa(pages.length)}
                </p>
              )}
              <Board
                design={p.sofreh.design}
                imageSrc={imageSrc(p.sofreh)}
                className={"mx-auto max-w-[380px] lg:w-[min(32rem,calc((100dvh-15rem)*0.75))] lg:max-w-none " + (newest ? "shadow-[0_0_55px_-14px_var(--gold)] " : "") + ((placing && newest) || (moving && hasMine) ? "touch-none" : "")}
                onPointerDown={(e) => {
                  if (step === "place" && newest) {
                    e.currentTarget.setPointerCapture(e.pointerId)
                    moveTo(e, e.currentTarget)
                  } else if (step === "move" && hasMine) {
                    e.currentTarget.setPointerCapture(e.pointerId)
                    moveOwnTo(e, e.currentTarget)
                  }
                }}
                onPointerMove={(e) => {
                  if (step === "place" && newest && e.buttons) moveTo(e, e.currentTarget)
                  else if (step === "move" && hasMine && e.buttons) moveOwnTo(e, e.currentTarget)
                }}
                onPointerUp={(e) => {
                  if (step === "place" && newest) nudgeDraft(posFrom(e, e.currentTarget))
                  else if (step === "move" && hasMine) nudgeMove(posFrom(e, e.currentTarget))
                }}
              >
                {p.items.map((it) => {
                  const isMine = it.id === mineId
                  const mp = moving && isMine ? movePos : null
                  const dim = (placing && newest) || (moving && hasMine)
                  return (
                    <Placed
                      key={it.id}
                      item={mp ? { ...it, x: mp.x, y: mp.y } : it}
                      label={pages[0].sofreh.hideNames ? null : it.guest}
                      artRev={artRevOf(it.kind)}
                      compact={total > 15}
                      aria-label={nameOf(it.kind) + (pages[0].sofreh.hideNames || !it.guest ? "" : t(" از ", " from ") + it.guest)}
                      className={(dim && !mp ? "pointer-events-none opacity-60 " : "") + (isMine ? "rounded-full ring-2 ring-offset-4 ring-offset-transparent " + (mp && moveOverlap ? "ring-red-400" : "ring-gold") : "") + (mp ? " z-10 cursor-grab" : "") + (mp && nudging ? " transition-[left,top] duration-300" : "")}
                    />
                  )
                })}
                {draft && placing && newest && (
                  <Placed item={draft} artRev={artRevOf(draft.kind)} tabIndex={-1} className={"z-10 cursor-grab rounded-full ring-2 ring-offset-4 ring-offset-transparent " + (draftOverlap ? "ring-red-400" : "ring-gold") + (nudging ? " transition-[left,top] duration-300" : "")} aria-label={nameOf(draft.kind)} />
                )}
              </Board>
            </div>
          )
        })}
      </div>
      {pages.length > 1 && <p className="mt-4 text-center text-sm text-muted-foreground">{t("صفحه‌های قبلی، پایین‌تر همین صفحه‌ان.", "Earlier sofrehs are further down this page.")}</p>}

      </section>


      <Drawer open={step === "pick" && !desktop} onOpenChange={(o) => !o && setStep(draft ? "place" : "view")}>
        <DrawerPopup showBar className="mx-auto max-w-md">
          <DrawerHeader>
            <DrawerTitle className="text-xl">{t("چی می‌ذاری؟", "What will you place?")}</DrawerTitle>
          </DrawerHeader>
          <DrawerPanel className="pb-6">
            <ItemGrid onPick={pickItem} unlocked={unlocked} allowPaid={allowPaid} paidFree={paidFree} prices={paidPrices} itemConfig={itemConfig} />
          </DrawerPanel>
        </DrawerPopup>
      </Drawer>



      <Drawer open={paySheetOpen && !!payKind} onOpenChange={(o) => {
        setPaySheetOpen(o)
        // Remember the dismissal so the sheet does not auto-reopen on
        // the next visit; picking the item again still reopens it.
        if (!o && payKind && payOrder && payStatus !== "verified") {
          const saved = readSavedPayOrder(sofreh.id)
          if (saved?.id === payOrder.id) writeSavedPayOrder(sofreh.id, { ...saved, dismissed: true })
        }
      }}>
        <DrawerPopup showBar showCloseButton className="mx-auto max-w-md">
          <DrawerHeader className="items-center text-center">
            {payKind && <ItemArt kind={payKind} artRev={artRevOf(payKind)} className="item-shadow mb-1 w-20" />}
            <DrawerTitle className="text-xl">{payKind ? nameOf(payKind) : ""}</DrawerTitle>
            <DrawerDescription className="text-[15px] leading-7">
              {en ? (
                <>This is a special item and costs {payKind ? num(paidPrices[payKind] ?? 0) : ""} Toman. Tap the payment button; the amount and code go with it, and the code is copied too. If Daramet does not fill them in, <strong className="font-bold text-[#e7b45a]">enter exactly this amount and paste the code into the donation message</strong>, then come back and tap “Check my payment”. I will check it here, and once it is confirmed you can place it.</>
              ) : (
                <>این چیدنی خاصه و {payKind ? fa(paidPrices[payKind] ?? 0) : ""} تومنه. دکمه پرداخت رو بزن؛ مبلغ و کد همراهش می‌رن و کد هم کپی می‌شه. اگه تو دارمت پر نشد، <strong className="font-bold text-[#e7b45a]">دقیقاً همین مبلغ رو بزن و کد رو تو پیام دونیت پیست کن</strong>، بعد برگرد و «پرداخت رو چک کن» رو بزن؛ همون‌جا چک می‌کنم و اگه تأیید شد می‌چینیش.</>
              )}
            </DrawerDescription>
          </DrawerHeader>
          <DrawerPanel className="pb-2">
            {payStatus === "verified" && payOrder && (
              <div className="mt-3 rounded-xl border border-primary/40 bg-primary/5 p-4 text-center">
                <p className="font-bold text-[#e7b45a]">{t("پرداختت تأیید شد 🎁 لینک گیفتت:", "Payment confirmed 🎁 Your gift link:")}</p>
                {giftLink ? (
                  <>
                    <input readOnly dir="ltr" value={giftLink} onFocus={(e) => e.currentTarget.select()} className="mt-2 w-full rounded-lg border bg-background px-2 py-2 text-left font-mono text-xs" />
                    <div className="mt-2 flex gap-2">
                      <Button size="sm" className="flex-1" onClick={() => { navigator.clipboard?.writeText(giftLink).catch(() => {}); toastManager.add({ title: t("لینک گیفت کپی شد.", "Gift link copied."), type: "success" }) }}>{t("کپی لینک", "Copy link")}</Button>
                      <Button size="sm" variant="outline" className="flex-1" onClick={() => { if (typeof navigator.share === "function") navigator.share({ title: t("هدیه‌ی یلدایی", "A Yalda gift"), url: giftLink }).catch(() => {}); else { navigator.clipboard?.writeText(giftLink).catch(() => {}); toastManager.add({ title: t("لینک گیفت کپی شد.", "Gift link copied."), type: "success" }) } }}>{t("اشتراک‌گذاری", "Share")}</Button>
                    </div>
                    <p className="mt-2 text-xs leading-5 text-muted-foreground">{t("این لینک فقط یه بار و فقط روی همین سفره کار می‌کنه؛ بفرستش برای هرکی دوست داری تا هدیه رو بچینه.", "This link works once, and only on this sofreh. Send it to whoever you like so they can place the gift.")}</p>
                  </>
                ) : (
                  <Button size="sm" className="mt-2 w-full" loading={giftLinkBusy} onClick={fetchGiftLink}>{t("لینک گیفت رو بگیر", "Get the gift link")}</Button>
                )}
              </div>
            )}
          </DrawerPanel>
          <DrawerFooter className="flex-col gap-2 sm:flex-col">
            {payStatus === "verified" && payOrder ? (
              <Button size="xl" className="w-full" onClick={() => { setPaySheetOpen(false); if (payKind) { setDraft((d) => ({ kind: payKind, x: d?.x ?? 0.5, y: d?.y ?? 0.5 })); setStep("place") } setPayOrder(null) }}>
                {t("خودم بچینمش", "I will place it myself")}
              </Button>
            ) : (<>
            <Button size="xl" className={"w-full " + (payOrder ? "" : "pointer-events-none opacity-50")} render={<a href={payOrder?.darametUrl ?? "https://daramet.com/decomysofreh"} target="_blank" rel="noopener noreferrer" aria-disabled={!payOrder} onClick={(e) => { e.preventDefault(); setPayConfirmChecked(false); setPayConfirmOpen(true) }} />}>
              {t("پرداخت تو دارمت", "Pay on Daramet")}
            </Button>
            <Button size="xl" variant="outline" className="w-full" loading={payBusy} disabled={!payOrder || payBusy} onClick={claimPaid}>
              {payBusy
                ? t("دارم چک می‌کنم…", "Checking…")
                : payStatus === "pending" || payStatus === "mismatch" || payStatus === "error"
                  ? t("دوباره چک کن", "Check again")
                  : t("برگشتم، پرداخت رو چک کن", "I am back, check my payment")}
            </Button>
            </>)}
            {paySheetOpen && !payBusy && (payStatus === "pending" || payStatus === "mismatch" || payStatus === "error") && (
              <p className="text-center text-sm leading-6 text-muted-foreground">
                {payStatus === "mismatch"
                  ? t("کد پیدا شد، ولی مبلغ درست نیست.", "The code was found, but the amount is not right.")
                  : payStatus === "error"
                    ? t("دارمت الان جواب نمی‌ده.", "Daramet is not answering right now.")
                    : t("پرداخت هنوز تو دارمت دیده نشد.", "The payment has not shown up in Daramet yet.")}
              </p>
            )}
          </DrawerFooter>
        </DrawerPopup>
      </Drawer>

      <Drawer open={payConfirmOpen && !!payKind} onOpenChange={(o) => { setPayConfirmOpen(o); if (!o) setPayConfirmChecked(false) }}>
        <DrawerPopup showBar showCloseButton className="mx-auto max-w-md">
          <DrawerHeader className="items-center text-center">
            <span className="mb-1 grid size-14 place-items-center rounded-full bg-gold/15 text-gold">
              <AlertTriangleIcon className="size-7" />
            </span>
            <DrawerTitle className="text-xl">{t("پرداخت تو دارمت", "Pay on Daramet")}</DrawerTitle>
            <DrawerDescription className="text-[15px] font-normal leading-7 text-foreground">
              {en ? (
                <>The page you are going to is the site donation page, <strong className="font-bold text-[#e7b45a]">so what you pay is not for the sofreh owner, it is for the site itself.</strong> Please keep that in mind. <strong className="font-bold text-[#e7b45a]">Do not change the donation amount or message, or automatic confirmation will fail.</strong> Your letter belongs on the sofreh, not on the donation page.</>
              ) : (
                <>صفحه‌ای که بهش منتقل می‌شید صفحه دونیت به سایته، <strong className="font-bold text-[#e7b45a]">یعنی هزینه‌ای که پرداخت می‌کنید برای صاحب سفره نیست، برای خود سایته.</strong> حواستون به این موضوع باشه لطفا. <strong className="font-bold text-[#e7b45a]">به هیچ عنوان هزینه دونیت و پیام دونیت رو تغییر ندید تا تایید خودکار به مشکل نخوره.</strong> نامه شما باید توی سفره نوشته بشه نه توی صفحه دونیت.</>
              )}
            </DrawerDescription>
          </DrawerHeader>
          <DrawerFooter className="flex-col gap-2 sm:flex-col">
            <label className="flex w-full cursor-pointer items-start gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3 text-start text-[15px] font-medium leading-7">
              <input
                type="checkbox"
                checked={payConfirmChecked}
                onChange={(e) => setPayConfirmChecked(e.target.checked)}
                className="mt-1.5 size-5 shrink-0 accent-[#e7b45a]"
              />
              <span>{t("تایید می‌کنم که هزینه برای سایت است و مبلغ و متن دونیت را تغییر نمی‌دهم", "I confirm that this payment is for the site and I will not change the donation amount or message")}</span>
            </label>
            <Button size="xl" className={"w-full " + (payOrder && payConfirmChecked ? "" : "pointer-events-none opacity-50")} render={<a href={payOrder?.darametUrl ?? "https://daramet.com/decomysofreh"} target="_blank" rel="noopener noreferrer" aria-disabled={!payOrder || !payConfirmChecked} onClick={(e) => { if (!payConfirmChecked) { e.preventDefault(); return } setPayConfirmOpen(false); setPayConfirmChecked(false); if (payOrder) { const saved = readSavedPayOrder(sofreh.id); if (saved?.id === payOrder.id) writeSavedPayOrder(sofreh.id, { ...saved, payClicked: true, dismissed: false }); navigator.clipboard?.writeText(payOrder.code).catch(() => {}); void fetch("/api/paid-order/" + payOrder.id + "/pay-click", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: payOrder.token }), keepalive: true }).catch(() => {}); if (openDaramet(payOrder.darametUrl ?? "https://daramet.com/decomysofreh")) e.preventDefault() } }} />}>
              {t("ادامه و پرداخت تو دارمت", "Continue and pay on Daramet")}
            </Button>
            <Button size="xl" variant="outline" className="w-full" onClick={() => { setPayConfirmOpen(false); setPayConfirmChecked(false) }}>
              {t("بیخیال", "Never mind")}
            </Button>
          </DrawerFooter>
        </DrawerPopup>
      </Drawer>

      {mineId && (
        <EditLetter
          open={editOpen}
          onOpenChange={setEditOpen}
          mineId={mineId}
          sofreh={sofreh}
          initialGuest={mineGuest ?? pages.flatMap((p) => p.items).find((it) => it.id === mineId)?.guest ?? ""}
          desktop={desktop}
          allowFile={allowFile}
          allowAudio={allowAudio}
          allowVideo={allowVideo}
          hasAudio={mineHasAudio}
          hasVideo={mineHasVideo}
          hasFile={mineHasFile}
          onSaved={(guest, hasVideo, hasAudio, hasFile) => {
            setMineGuest(guest)
            setMineHasAudio(hasAudio)
            setMineHasVideo(hasVideo)
            setMineHasFile(hasFile)
            setPages((ps) => ps.map((p) => ({ ...p, items: p.items.map((it) => (it.id === mineId ? { ...it, guest } : it)) })))
          }}
        />
      )}

      <Drawer open={step === "done" && !desktop} onOpenChange={(o) => !o && (setDraft(null), setDoneDelete(false), setStep("view"))}>
        <DrawerPopup showBar className="mx-auto max-w-md">
          {doneDelete && mineId ? (
            <>
              <DrawerHeader className="items-center text-center">
                <span className="mb-1 grid size-14 place-items-center rounded-full bg-destructive/10 text-destructive-foreground">
                  <Trash2Icon className="size-6" />
                </span>
                <DrawerTitle className="text-xl">{t("چیدنی‌ت حذف بشه؟", "Delete your item?")}</DrawerTitle>
                <DrawerDescription className="text-[15px] leading-7">
                  {t("چیزی که گذاشتی با پیامت برای همیشه پاک می‌شه و برنمی‌گرده. بعدش می‌تونی دوباره یه چیز دیگه بچینی.", "What you placed, together with your message, will be deleted for good. Afterwards you can place something else.")}
                </DrawerDescription>
              </DrawerHeader>
              <DrawerFooter className="flex-col gap-2 sm:flex-col">
                <DeleteMineConfirm mineId={mineId} onDeleted={onMineDeleted} onCancel={() => setDoneDelete(false)} />
              </DrawerFooter>
            </>
          ) : (
            <>
              <DrawerHeader className="items-center text-center">
                {draft && <ItemArt kind={draft.kind} artRev={artRevOf(draft.kind)} className="item-shadow mb-1 w-16" />}
                <DrawerTitle className="text-xl">{en ? sofreh.name + "'s sofreh" : "سفرهٔ " + sofreh.name}</DrawerTitle>
                <DrawerDescription className="text-[15px] leading-7">
                  {t("پیامت از غروب ۳۰ آذر، شب یلدا، براش باز می‌شه. یه سفره بنداز تا دوستات برات بچیننش.", "Your message opens for them at sunset on Yalda night, December 21. Make your own sofreh so your friends can set it for you.")}
                </DrawerDescription>
              </DrawerHeader>
              <DrawerFooter className="flex-col gap-2 sm:flex-col">
                <Button size="xl" className="w-full" render={<Link href={createHref} prefetch={false} />}>
                  {t("سفره خودتو بنداز", "Make your own sofreh")}
                </Button>
                {canPlaceMore && (
                  <Button size="xl" variant="outline" className="w-full" onClick={() => (setDraft(null), setStep("pick"))}>
                    {t("یه چیزی دیگه بذار", "Place something else")}
                  </Button>
                )}
                {mineId && (
                  <QuietMineActions mineId={mineId} canMove={canMove} moveDeadline={moveDeadline} moveStarting={moveStarting} canEdit={!lettersUnlocked} onMove={startMove} onEdit={() => setEditOpen(true)} onDeleted={onMineDeleted} />
                )}
              </DrawerFooter>
            </>
          )}
        </DrawerPopup>
      </Drawer>
      <aside ref={sidePanel} onKeyDown={(event) => {
        if (event.key !== "Escape" || step !== "pick" || !event.currentTarget.contains(event.target as Node)) return
        event.preventDefault()
        restorePickerFocus.current = true
        setStep(draft ? "place" : "view")
      }} className={"hidden space-y-4 lg:sticky lg:top-8 lg:order-1 lg:block" + (step === "write" && letterExpanded ? " z-20" : "")}>
        {(step === "pick" || step === "place") && (
          <SidePanel title={t("چی می‌ذاری؟", "What will you place?")}>
            <ItemGrid onPick={pickItem} unlocked={unlocked} allowPaid={allowPaid} paidFree={paidFree} prices={paidPrices} itemConfig={itemConfig} />
            {step === "place" && (
              <div className="mt-5 flex gap-2">
                <Button size="xl" className="flex-1" onClick={goWrite}>
                  {t("همین‌جا خوبه", "This spot is good")}
                </Button>
                {!gift && (
                  <Button data-open-picker="" size="xl" variant="outline" onClick={() => setStep("pick")}>
                    {t("عوضش کن", "Change it")}
                  </Button>
                )}
              </div>
            )}
          </SidePanel>
        )}
        {step === "view" && (
          <SidePanel>
            <Actions mineId={mineId} canMove={canMove} moveDeadline={moveDeadline} canPlaceMore={canPlaceMore} canEdit={!lettersUnlocked} onMove={startMove} onPick={() => setStep("pick")} createHref={createHref} onDeleted={onMineDeleted} onEdit={() => setEditOpen(true)} />
          </SidePanel>
        )}
        {step === "move" && (
          <SidePanel>
            <div className="flex flex-col gap-2">
              <Button size="xl" variant="outline" className="w-full pointer-events-none" tabIndex={-1} aria-live="polite"><MoveCountdown deadline={moveDeadline} en={en} moving /></Button>
              <Button size="xl" className="w-full" loading={moveBusy} onClick={confirmMove}>
                {t("همین‌جا خوبه", "This spot is good")}
              </Button>
              <Button size="xl" variant="outline" className="w-full" disabled={moveBusy} onClick={cancelMove}>
                {t("بیخیال", "Never mind")}
              </Button>
            </div>
          </SidePanel>
        )}
      {draft && (
        <WriteDrawer
          open={step === "write"}
          onOpenChange={(o) => !o && (setStep("place"), setLetterExpanded(false))}
          sofreh={sofreh}
          draft={draft}
          inline={desktop}
          allowFile={allowFile}
          allowAudio={allowAudio}
          allowVideo={allowVideo}
          paidOrder={paidPrices[draft.kind] ? unlocked[draft.kind] : undefined}
          giftToken={gift && gift.kind === draft.kind ? gift.token : undefined}
          expanded={letterExpanded}
          onExpandedChange={setLetterExpanded}
          onDone={(id, guest, sofrehId, x, y, hasVideo, hasAudio, hasFile) => {
            if (Math.hypot(x - draft.x, (y - draft.y) * (4 / 3)) > 0.02) nudgeToast()
            setPages((ps) => {
              const idx = ps.findIndex((p) => p.sofreh.id === sofrehId)
              const item = { id, guest, kind: draft.kind, x, y }
              if (idx >= 0) return ps.map((p, j) => (j === idx ? { ...p, items: [...p.items.filter((it) => it.id !== id), item] } : p))
              return [...ps, { sofreh: { ...sofreh, id: sofrehId }, items: [item] }]
            })
            // A gifted item is not the recipient's own placement (it has
            // its own guest hash), so it does not become "mine".
            if (!(gift && gift.kind === draft.kind)) {
              setMineId(id)
              setMineGuest(guest)
              setMineHasAudio(hasAudio)
              setMineHasVideo(hasVideo)
              setMineHasFile(hasFile)
              setMineMoveStartedAt(null)
            } else {
              setGift(null)
              setGiftNote(en ? "Your gift was placed on " + sofreh.name + "'s sofreh. Thank you!" : "هدیه‌ات روی سفرهٔ " + sofreh.name + " چیده شد. مرسی!")
              window.history.replaceState(null, "", window.location.pathname)
            }
            setDoneDelete(false)
            if (paidPrices[draft.kind]) clearSavedPayOrder(sofreh.id)
            setStep("done")
          }}
        />
      )}
        {desktop && step === "done" && (
          <SidePanel>
            {doneDelete && mineId ? (
              <div className="flex flex-col items-center gap-2 text-center">
                <span className="mb-1 grid size-14 place-items-center rounded-full bg-destructive/10 text-destructive-foreground">
                  <Trash2Icon className="size-6" />
                </span>
                <h2 className="text-xl font-bold">{t("چیدنی‌ت حذف بشه؟", "Delete your item?")}</h2>
                <p className="text-[15px] leading-7 text-muted-foreground">{t("چیزی که گذاشتی با پیامت برای همیشه پاک می‌شه و برنمی‌گرده. بعدش می‌تونی دوباره یه چیز دیگه بچینی.", "What you placed, together with your message, will be deleted for good. Afterwards you can place something else.")}</p>
                <div className="mt-2 w-full">
                  <DeleteMineConfirm mineId={mineId} onDeleted={onMineDeleted} onCancel={() => setDoneDelete(false)} />
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 text-center">
                {draft && <ItemArt kind={draft.kind} artRev={artRevOf(draft.kind)} className="item-shadow mb-1 w-16" />}
                <h2 className="text-xl font-bold">{en ? sofreh.name + "'s sofreh" : "سفرهٔ " + sofreh.name}</h2>
                <p className="text-[15px] leading-7 text-muted-foreground">{t("پیامت از غروب ۳۰ آذر، شب یلدا، براش باز می‌شه. یه سفره بنداز تا دوستات برات بچیننش.", "Your message opens for them at sunset on Yalda night, December 21. Make your own sofreh so your friends can set it for you.")}</p>
                <Button size="xl" className="mt-2 w-full" render={<Link href={createHref} prefetch={false} />}>
                  {t("سفره خودتو بنداز", "Make your own sofreh")}
                </Button>
                {canPlaceMore && (
                  <Button size="xl" variant="outline" className="w-full" onClick={() => (setDraft(null), setStep("pick"))}>
                    {t("یه چیزی دیگه بذار", "Place something else")}
                  </Button>
                )}
                {mineId && (
                  <QuietMineActions mineId={mineId} canMove={canMove} moveDeadline={moveDeadline} moveStarting={moveStarting} canEdit={!lettersUnlocked} onMove={startMove} onEdit={() => setEditOpen(true)} onDeleted={onMineDeleted} />
                )}
              </div>
            )}
          </SidePanel>
        )}
      </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 bg-background/95 lg:hidden px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-md flex-col gap-2">
          {step === "place" ? (
            <div className="flex gap-2">
              <Button size="xl" className="flex-1" onClick={goWrite}>
                {t("همین‌جا خوبه", "This spot is good")}
              </Button>
              {!gift && (
                <Button size="xl" variant="outline" onClick={() => setStep("pick")}>
                  {t("عوضش کن", "Change it")}
                </Button>
              )}
            </div>
          ) : step === "move" ? (
            <div className="flex flex-col gap-2">
              <Button size="xl" variant="outline" className="w-full pointer-events-none" tabIndex={-1} aria-live="polite"><MoveCountdown deadline={moveDeadline} en={en} moving /></Button>
              <div className="flex gap-2">
                <Button size="xl" className="flex-1" loading={moveBusy} onClick={confirmMove}>
                  {t("همین‌جا خوبه", "This spot is good")}
                </Button>
                <Button size="xl" variant="outline" disabled={moveBusy} onClick={cancelMove}>
                  {t("بیخیال", "Never mind")}
                </Button>
              </div>
            </div>
          ) : mineId ? (
            <>
              {canPlaceMore ? (
                <Button size="xl" className="w-full" onClick={() => setStep("pick")}>
                  {t("یه چیزی بذار روی سفره", "Place something on the sofreh")}
                </Button>
              ) : (
                <Button size="xl" className="w-full" render={<Link href={createHref} prefetch={false} />}>
                  {t("سفره خودتو بنداز", "Make your own sofreh")}
                </Button>
              )}
              <QuietMineActions mineId={mineId} canMove={canMove} moveDeadline={moveDeadline} moveStarting={moveStarting} canEdit={!lettersUnlocked} onMove={startMove} onEdit={() => setEditOpen(true)} onDeleted={onMineDeleted} />
              {canPlaceMore && (
                <Button variant="link" className="h-8 text-muted-foreground" render={<Link href={createHref} prefetch={false} />}>
                  {t("سفره خودتو بنداز", "Make your own sofreh")}
                </Button>
              )}
            </>
          ) : (
            <>
              <Button size="xl" className="w-full" onClick={() => setStep("pick")}>
                {t("یه چیزی بذار روی سفره", "Place something on the sofreh")}
              </Button>
              <Button variant="link" className="text-muted-foreground" render={<Link href={createHref} prefetch={false} />}>
                {t("سفره خودتو بنداز", "Make your own sofreh")}
              </Button>
            </>
          )}
        </div>
      </div>

    </main>
    </ThemeVarsProvider>
    </BoardRequestsContext.Provider>
    </LangCtx.Provider>
  )
}


export { FalDrawer } from "./guest/fal-drawer"
