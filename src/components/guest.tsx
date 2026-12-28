"use client"

import { useVideoMessage } from "./video-message"
import { BoardRequestsContext, useBeginBoardMutation, useBoardSync } from "./guest/use-board-sync"
import { MoveCountdown, useMoveWindow } from "./guest/move-countdown"

import { AlertTriangleIcon, BookOpenIcon, CheckCircle2Icon, CircleHelpIcon, ImageIcon, LoaderCircleIcon, LockIcon, Maximize2Icon, PencilIcon, MicIcon, Minimize2Icon, RotateCcwIcon, SquareIcon, Trash2Icon, XIcon } from "lucide-react"
import Link from "next/link"
import { createContext, useContext, useEffect, useRef, useState } from "react"

import { ItemArt } from "@/components/art/items"
import { HeaderBrand } from "@/components/header-brand"
import { FalView } from "@/components/fal"
import { SnowOverlay } from "@/components/snow"
import { WalkingCat } from "./walking-cat"
import { Board, fa, imageSrc, Placed, ThemeBackdrop } from "@/components/sofreh"
import { ThemeVarsProvider } from "@/components/theme-context"
import { Button } from "@/components/ui/button"
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerClose, DrawerDescription, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { toastManager } from "@/components/ui/toast"
import { useDesktop } from "@/lib/desktop"
import { openDaramet } from "@/lib/daramet-open"
import { ITEMS, ITEMS_EN, LIMITS, PAID_ITEMS, humanSize, humanSizeEn, type ItemConfigEntry, type ItemKind, type PaidPrices, type PublicItem, type Sofreh, type ThemeVars } from "@/lib/catalog"
import { MAX_AUDIO_RAW, MAX_PIC, MOVE_WINDOW_MS, RECORDING_AUDIO_CONSTRAINTS, VOICE_AUDIO_BITS_PER_SECOND } from "@/lib/config"
import { seal, sealBytes, sealFile } from "@/lib/e2e"
import { readMySofreh } from "@/lib/my-sofreh"
import { validateAudioBlob } from "@/lib/filecheck"
import { nearestFreeSpot, overlaps } from "@/lib/placement"
import type { Ghazal } from "@/lib/types"

type Step = "view" | "pick" | "place" | "write" | "done" | "move"

// Guest language: the owner picks it in settings (Sofreh.language).
// Persian is the default and every string below keeps its Persian
// text first; t() only swaps in English for an English sofreh.
const LangCtx = createContext(false)
function useLang() {
  const en = useContext(LangCtx)
  return {
    en,
    t: (faText: string, enText: string) => (en ? enText : faText),
    num: (n: number) => (en ? n.toLocaleString("en-US") : fa(n)),
    size: (n: number) => (en ? humanSizeEn(n) : humanSize(n)),
    // Server errors are Persian; an English guest gets a plain
    // English fallback instead of a message they cannot read.
    err: (serverError: string | undefined, faText: string, enText: string) => (en ? enText : (serverError ?? faText)),
  }
}


type SavedPayOrder = { kind: ItemKind; id: string; code: string; amount: number; token: string; darametUrl?: string; verified?: boolean; channel?: "donation" | "plus"; productUrl?: string; dismissed?: boolean; payClicked?: boolean }

function payStoreKey(sofrehId: string) {
  return "paid-order:" + sofrehId
}

function readSavedPayOrder(sofrehId: string): SavedPayOrder | null {
  try {
    const raw = localStorage.getItem(payStoreKey(sofrehId))
    if (!raw) return null
    const v = JSON.parse(raw) as SavedPayOrder
    if (!v?.id || !v?.code || !v?.token || !v?.kind) return null
    return v
  } catch {
    return null
  }
}

function writeSavedPayOrder(sofrehId: string, order: SavedPayOrder) {
  try { localStorage.setItem(payStoreKey(sofrehId), JSON.stringify(order)) } catch {}
}

// The guest's own letter text, kept only on this device so the edit
// form can prefill it; the sealed copy on the server cannot be read
// back by the guest (only the owner key opens it).
function letterStoreKey(itemId: string) {
  return "my-letter:" + itemId
}
function readSavedLetter(itemId: string): { guest: string; message: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem(letterStoreKey(itemId)) ?? "null") as { guest?: string; message?: string } | null
    return v && typeof v.message === "string" ? { guest: v.guest ?? "", message: v.message } : null
  } catch {
    return null
  }
}
function writeSavedLetter(itemId: string, guest: string, message: string) {
  try { localStorage.setItem(letterStoreKey(itemId), JSON.stringify({ guest, message })) } catch {}
}
function clearSavedLetter(itemId: string) {
  try { localStorage.removeItem(letterStoreKey(itemId)) } catch {}
}

function clearSavedPayOrder(sofrehId: string) {
  try { localStorage.removeItem(payStoreKey(sofrehId)) } catch {}
}

export function GuestBoard({ pages: initialPages, initialETag, allowFile, allowVideo, allowAudio, allowPaid, paidFree, prices, itemConfig, themeVars, initialMineId, initialMineMoveStartedAt, initialMineGuest, initialMineHasVideo, initialMineHasAudio, initialMineHasFile, unlocked: lettersUnlocked, canPlaceMore }: { pages: { sofreh: Sofreh; items: PublicItem[] }[]; initialETag?: string | null; allowFile?: boolean; allowVideo?: boolean; allowAudio?: boolean; allowPaid?: boolean; paidFree?: boolean; prices?: PaidPrices; itemConfig?: ItemConfigEntry[]; themeVars?: ThemeVars; initialMineId: string | null; initialMineMoveStartedAt: number | null; initialMineGuest?: string | null; initialMineHasVideo?: boolean; initialMineHasAudio?: boolean; initialMineHasFile?: boolean; unlocked?: boolean; canPlaceMore?: boolean }) {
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
      <aside className={"hidden space-y-4 lg:sticky lg:top-8 lg:order-1 lg:block" + (step === "write" && letterExpanded ? " z-20" : "")}>
        {(step === "pick" || step === "place") && (
          <SidePanel title={t("چی می‌ذاری؟", "What will you place?")}>
            <ItemGrid onPick={pickItem} unlocked={unlocked} allowPaid={allowPaid} paidFree={paidFree} prices={paidPrices} itemConfig={itemConfig} />
            {step === "place" && (
              <div className="mt-5 flex gap-2">
                <Button size="xl" className="flex-1" onClick={goWrite}>
                  {t("همین‌جا خوبه", "This spot is good")}
                </Button>
                {!gift && (
                  <Button size="xl" variant="outline" onClick={() => setStep("pick")}>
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
          prices={paidPrices}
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

function WriteDrawer({
  open,
  onOpenChange,
  sofreh,
  draft,
  onDone,
  inline,
  allowFile,
  allowAudio,
  allowVideo,
  paidOrder,
  giftToken,
  prices,
  expanded,
  onExpandedChange,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  sofreh: Sofreh
  draft: { kind: ItemKind; x: number; y: number }
  onDone: (id: string, guest: string, sofrehId: string, x: number, y: number, hasVideo: boolean, hasAudio: boolean, hasFile: boolean) => void
  inline?: boolean
  allowFile?: boolean
  allowAudio?: boolean
  allowVideo?: boolean
  paidOrder?: { id: string; token: string }
  giftToken?: string
  prices: PaidPrices
  expanded: boolean
  onExpandedChange: (v: boolean) => void
}) {
  const { en, t, num, size, err } = useLang()
  const beginMutation = useBeginBoardMutation()
  const [guest, setGuest] = useState("")
  const [message, setMessage] = useState("")
  // mobile bottom sheet: page 1 is name + text letter, page 2 the
  // optional non-text letter, so the two never get mixed up
  const [page, setPage] = useState<1 | 2>(1)
  const [fal, setFal] = useState<Ghazal | null>(null)
  const [falOpen, setFalOpen] = useState(false)
  const [busy, setBusy] = useState<"fal" | "send" | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [fileUrl, setFileUrl] = useState<string | null>(null)
  const imgRef = useRef<HTMLInputElement>(null)
  const honey = useRef<HTMLInputElement>(null)

  // voice note recorder; shown only on E2E sofrehs, sealed in this browser
  const [recState, setRecState] = useState<"idle" | "recording" | "done">("idle")
  const [recBlob, setRecBlob] = useState<Blob | null>(null)
  const [recMime, setRecMime] = useState("")
  const [recSecs, setRecSecs] = useState(0)
  const [recBytes, setRecBytes] = useState(0)
  const [recUrl, setRecUrl] = useState<string | null>(null)
  const recRef = useRef<MediaRecorder | null>(null)
  const recStream = useRef<MediaStream | null>(null)
  const recChunks = useRef<Blob[]>([])
  const recTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const recSecsRef = useRef(0)
  const recDiscard = useRef(false)

  useEffect(() => {
    if (!recBlob) return
    const url = URL.createObjectURL(recBlob)
    setRecUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [recBlob])

  // thumbnail preview for an attached picture
  useEffect(() => {
    if (!file || !file.type.startsWith("image/")) {
      setFileUrl(null)
      return
    }
    const url = URL.createObjectURL(file)
    setFileUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function pickFile(f: File | null) {
    if (f && !f.type.startsWith("image/")) {
      toastManager.add({ title: t("فقط عکس می‌تونی ضمیمه کنی.", "You can only attach a picture."), type: "error" })
      return
    }
    if (f && f.size > MAX_PIC) {
      toastManager.add({ title: t("عکس باید کمتر از ۱ مگابایت باشه.", "The picture must be under 1 MB."), type: "error" })
      return
    }
    setFile(f)
  }

  function stopRec(tooBig: boolean) {
    if (tooBig) {
      recDiscard.current = true
      toastManager.add({ title: t("صدا بیشتر از ۵ مگابایت شد.", "The voice note went over 5 MB."), type: "error" })
    }
    const rec = recRef.current
    if (rec && rec.state !== "inactive") {
      rec.stop()
      return
    }
    if (recTimer.current) {
      clearInterval(recTimer.current)
      recTimer.current = null
    }
    recStream.current?.getTracks().forEach((t) => t.stop())
    recStream.current = null
  }

  // closing the drawer mid-recording stops the mic; the finished take, if any, is kept
  useEffect(() => {
    if (!open) {
      stopRec(false)
      setPage(1)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open ])

  async function startRec() {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      toastManager.add({ title: t("این مرورگر ضبط صدا رو پشتیبانی نمی‌کنه.", "This browser does not support voice recording."), type: "error" })
      return
    }
    let mime = ""
    for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]) {
      if (MediaRecorder.isTypeSupported(m)) {
        mime = m
        break
      }
    }
    if (!mime) {
      toastManager.add({ title: t("این مرورگر ضبط صدا رو پشتیبانی نمی‌کنه.", "This browser does not support voice recording."), type: "error" })
      return
    }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: RECORDING_AUDIO_CONSTRAINTS })
    } catch (e) {
      const name = (e as Error)?.name
      if (name === "NotAllowedError") toastManager.add({ title: t("دسترسی به میکروفون رد شده. تو تنظیمات مرورگر، برای این سایت میکروفون رو فعال کن.", "Microphone access was denied. Allow the microphone for this site in your browser settings."), type: "error" })
      else if (name === "NotFoundError") toastManager.add({ title: t("میکروفونی پیدا نشد.", "No microphone was found."), type: "error" })
      else toastManager.add({ title: t("به میکروفون دسترسی ندادید.", "Microphone access was not granted."), type: "error" })
      return
    }
    recStream.current = stream
    recChunks.current = []
    recDiscard.current = false
    recSecsRef.current = 0
    const rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: VOICE_AUDIO_BITS_PER_SECOND })
    recRef.current = rec
    rec.ondataavailable = (e) => {
      if (!e.data.size) return
      recChunks.current.push(e.data)
      const total = recChunks.current.reduce((n, c) => n + c.size, 0)
      setRecBytes(total)
      if (total > MAX_AUDIO_RAW) stopRec(true)
    }
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop())
      recStream.current = null
      if (recTimer.current) {
        clearInterval(recTimer.current)
        recTimer.current = null
      }
      if (recDiscard.current) {
        recDiscard.current = false
        recChunks.current = []
        setRecBlob(null)
        setRecMime("")
        setRecState("idle")
        return
      }
      const blob = new Blob(recChunks.current, { type: mime })
      // the server can never check sealed audio bytes, so the take is
      // validated here, before sealing: it must be a real audio container
      if (!(await validateAudioBlob(blob))) {
        recChunks.current = []
        setRecBlob(null)
        setRecMime("")
        setRecState("idle")
        toastManager.add({ title: t("صدای ضبط‌شده معتبر نیست. دوباره ضبط کن.", "That recording is not valid. Record it again."), type: "error" })
        return
      }
      setRecMime(mime)
      setRecBlob(blob)
      setRecState("done")
    }
    rec.start(250)
    setRecSecs(0)
    setRecBytes(0)
    setRecState("recording")
    recTimer.current = setInterval(() => {
      recSecsRef.current += 1
      setRecSecs(recSecsRef.current)
      if (recSecsRef.current >= 480) stopRec(false)
    }, 1000)
  }

  function discardRec() {
    setRecBlob(null)
    setRecMime("")
    setRecSecs(0)
    setRecBytes(0)
    setRecState("idle")
  }

  // if this browser already made a sofreh, prefill the name with it
  useEffect(() => {
    const mine = readMySofreh()
    if (mine?.name) setGuest(mine.name.slice(0, LIMITS.name))
  }, [])

  async function getFal() {
    setBusy("fal")
    const res = await fetch("/api/fal").catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(null)
    if (!res?.ok) return toastManager.add({ title: err(data?.error, "اینترنت قطع شد، دوباره امتحان کن.", "The connection dropped. Try again."), type: "error" })
    setFal(data)
    setFalOpen(true)
  }

  const video = useVideoMessage(t, open, sofreh.pubKey, allowVideo, !!busy || recState === "recording")

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (video.busy) return
    if (file && file.size > MAX_PIC) return toastManager.add({ title: t("عکس باید کمتر از ۱ مگابایت باشه.", "The picture must be under 1 MB."), type: "error" })
    if (recBlob && recBlob.size > MAX_AUDIO_RAW) return toastManager.add({ title: t("صدا بیشتر از ۵ مگابایت شد.", "The voice note went over 5 MB."), type: "error" })
    const mutation = beginMutation()
    if (!mutation) return
    try {
      setBusy("send")
      let res: Response | null
      const hasAudio = !!recBlob && !!sofreh.pubKey
      if (allowFile || hasAudio || video.blob) {
        // multipart: the file rides along with the placement fields
        const form = new FormData()
        form.append("kind", draft.kind)
        form.append("x", String(draft.x))
        form.append("y", String(draft.y))
        form.append("guest", guest)
        if (sofreh.pubKey) form.append("enc", JSON.stringify(await seal(sofreh.pubKey, message.trim())))
        else form.append("message", message)
        if (fal) form.append("falId", String(fal.id))
        form.append("website", honey.current?.value ?? "")
        if (paidOrder) {
          form.append("paidOrderId", paidOrder.id)
          form.append("paidToken", paidOrder.token)
        }
        if (giftToken) form.append("giftToken", giftToken)
        if (file && sofreh.pubKey) {
          // sealed in this browser: server stores ciphertext only, and
          // the name/mime/size ride inside the sealed metadata
          const sealedFile = await sealFile(sofreh.pubKey, new Uint8Array(await file.arrayBuffer()), {
            name: file.name.slice(0, 200),
            mime: file.type || "application/octet-stream",
            size: file.size,
          })
          form.append("file", new File([sealedFile.ct], "file.bin", { type: "application/octet-stream" }))
          form.append("fileEnc", JSON.stringify(sealedFile.fileEnc))
        }
        await video.append(form)
        if (hasAudio && recBlob && sofreh.pubKey) {
          const sealed = await sealBytes(sofreh.pubKey, new Uint8Array(await recBlob.arrayBuffer()))
          form.append("audio", new File([sealed.ct], "audio.bin", { type: "application/octet-stream" }))
          form.append("audioEnc", JSON.stringify({ epk: sealed.epk, iv: sealed.iv, mime: recMime }))
        }
        res = await fetch("/api/sofreh/" + sofreh.id + "/items", { method: "POST", signal: mutation.signal, body: form }).catch(() => null)
      } else {
        res = await fetch("/api/sofreh/" + sofreh.id + "/items", {
          method: "POST",
          signal: mutation.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...draft, guest, paidOrderId: paidOrder?.id, paidToken: paidOrder?.token, ...(giftToken ? { giftToken } : {}), ...(sofreh.pubKey ? { enc: await seal(sofreh.pubKey, message.trim()) } : { message }), falId: fal?.id ?? null, website: honey.current?.value }),
        }).catch(() => null)
      }
      const data = await res?.json().catch(() => null)
      if (mutation.signal.aborted) return
      if (!res?.ok || !data?.id) return toastManager.add({ title: err(data?.error, "اینترنت قطع شد، دوباره امتحان کن.", "The connection dropped. Try again."), type: "error" })
      writeSavedLetter(data.id, guest.trim(), message.trim())
      onDone(data.id, guest.trim(), data.sofrehId ?? sofreh.id, data.x ?? draft.x, data.y ?? draft.y, !!video.blob, hasAudio, !!(file && sofreh.pubKey))
    } catch {
      if (!mutation.signal.aborted) toastManager.add({ title: t("اینترنت قطع شد، دوباره امتحان کن.", "The connection dropped. Try again."), type: "error" })
    } finally {
      mutation.finish()
      if (!mutation.signal.aborted) setBusy(null)
    }
  }

  // optional picture attach while the admin toggle is on; the
  // attachment is owner-only, like the letter
  const filePicker = !allowFile || !sofreh.pubKey ? null : (
    <div className="space-y-2">
      <Label>{t("یه عکس ضمیمه کن (اختیاری)", "Attach a picture (optional)")}</Label>
      <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={(e) => { pickFile(e.target.files?.[0] ?? null); e.target.value = "" }} />
      {file ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          {fileUrl && (
            <img src={fileUrl} alt={file.name} className="mx-auto max-h-28 w-auto max-w-full rounded-lg border object-contain" />
          )}
          <div className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate text-sm font-bold">{file.name}</span>
            <span className="shrink-0 text-sm text-muted-foreground">{size(file.size)}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("برداشتن عکس", "Remove picture")}
              onClick={() => {
                setFile(null)
                if (imgRef.current) imgRef.current.value = ""
              }}
            >
              <XIcon />
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" variant="outline" size="xl" className="w-full" onClick={() => imgRef.current?.click()}>
          <ImageIcon />
          {t("انتخاب عکس", "Choose a picture")}
        </Button>
      )}
      <p className="text-xs text-muted-foreground">{t("فقط عکس، حداکثر ۱ مگابایت.", "Pictures only, up to 1 MB.")}</p>
    </div>
  )

  // optional voice note, only on E2E sofrehs and only while the admin toggle is on; sealed in this browser, heard only by the owner after Yalda night
  const recorder = !sofreh.pubKey || !allowAudio ? null : (
    <div className="space-y-2">
      <Label>{t("یه پیام صوتی هم بذار (اختیاری)", "Add a voice message too (optional)")}</Label>
      {recState === "recording" ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          <p className="text-sm font-bold tabular-nums">{t("در حال ضبط", "Recording")} · {num(recSecs)}{t(" ثانیه", " seconds")} · {size(recBytes)}</p>
          <Button type="button" variant="outline" size="xl" className="w-full" onClick={() => stopRec(false)}>
            <SquareIcon />
            {t("توقف", "Stop")}
          </Button>
        </div>
      ) : recState === "done" && recBlob && recUrl ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          <audio controls src={recUrl} className="w-full" />
          <p className="text-xs text-muted-foreground">
            {num(recSecs)}{t(" ثانیه", " seconds")} · {size(recBlob.size)}
          </p>
          <Button type="button" variant="outline" size="xl" className="w-full" onClick={discardRec}>
            <RotateCcwIcon />
            {t("دوباره ضبط کن", "Record again")}
          </Button>
        </div>
      ) : (
        <>
          <Button type="button" variant="outline" size="xl" className="w-full" disabled={video.busy} onClick={startRec}>
            <MicIcon />
            {t("ضبط صدا", "Record a voice message")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("حداکثر ۵ مگابایت، حدود ۸ دقیقه.", "Up to 5 MB, about 8 minutes.")}</p>
        </>
      )}
    </div>
  )

  const falDrawer = <FalDrawer ghazal={fal} open={falOpen} onOpenChange={setFalOpen} note={en ? "This fal stays with your message for " + sofreh.name + "." : "این فال کنار پیامت برای " + sofreh.name + " می‌مونه."} animate />
  const expandButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="shrink-0"
      aria-label={expanded ? t("کوچک کردن فرم", "Shrink the form") : t("بزرگ کردن فرم", "Expand the form")}
      aria-pressed={expanded}
      onClick={() => onExpandedChange(!expanded)}
    >
      {expanded ? <Minimize2Icon /> : <Maximize2Icon />}
    </Button>
  )
  const messageBox = expanded ? "min-h-[45dvh] text-base leading-7" : "min-h-28 text-base leading-7"
  if (inline)
    return (
      <>
        {open && (
          <SidePanel className={expanded ? "fixed inset-x-4 top-6 bottom-6 z-50 overflow-y-auto shadow-2xl lg:inset-x-16" : undefined}>
          <form onSubmit={send} >
            <div className="mb-4 flex items-start justify-between gap-2">
              <div className="space-y-1">
                <h2 className="text-xl font-bold">{en ? "A message for " + sofreh.name : "یه پیام برای " + sofreh.name}</h2>
                <p className="text-sm text-muted-foreground">{en ? "Your message stays sealed until sunset on Yalda night, December 21, and only " + sofreh.name + " will read it." : "پیامت تا غروب ۳۰ آذر، شب یلدا، قفله و فقط خود " + sofreh.name + " می‌خونه‌اش."}</p>
              </div>
              {expandButton}
            </div>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="guest">{t("اسمت", "Your name")}</Label>
                <Input id="guest" required maxLength={LIMITS.name} value={guest} onChange={(e) => setGuest(e.target.value)} className="h-11 text-base" autoComplete="given-name" />
              </div>
              <div className="space-y-2">
                <div className="flex items-baseline justify-between">
                  <Label htmlFor="message">{t("پیامت", "Your message")}</Label>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {num([...message].length)} / {num(LIMITS.message)}
                  </span>
                </div>
                <Textarea id="message" required maxLength={LIMITS.message} value={message} onChange={(e) => setMessage(e.target.value)} className={messageBox} />
              </div>
              <input ref={honey} tabIndex={-1} autoComplete="off" aria-hidden className="absolute h-0 w-0 opacity-0" />
              {recorder}
              {video.box}
              {filePicker}
              {draft.kind !== "divan" ? null : fal ? (
                <div className="flex items-center gap-3 rounded-xl border bg-muted p-3">
                  <ItemArt kind="divan" className="w-10 shrink-0" />
                  <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setFalOpen(true)}>
                    <span className="block text-sm font-bold">{en ? "A Hafez fal for " + sofreh.name : "فال حافظ برای " + sofreh.name}</span>
                    <span className="block truncate text-sm text-muted-foreground">{fal.couplets[0]?.[0]}</span>
                  </button>
                  <Button type="button" variant="ghost" size="icon" aria-label={t("برداشتن فال", "Remove the fal")} onClick={() => setFal(null)}>
                    <XIcon />
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="outline" size="xl" className="w-full" loading={busy === "fal"} onClick={getFal}>
                  <BookOpenIcon />
                  {t("فال حافظ بگیر", "Draw a Hafez fal")}
                </Button>
              )}
            </div>

              <Button type="submit" size="xl" className="mt-3 w-full" disabled={video.busy} loading={busy === "send"}>
                {t("بذار روی سفره", "Place it on the sofreh")}
              </Button>
          </form>
          </SidePanel>
        )}
        {falDrawer}
      </>
    )
  const hasSecondPage = !!(recorder || video.box || filePicker || draft.kind === "divan")
  function goNext() {
    if (!guest.trim() || !message.trim())
      return toastManager.add({ title: t("اول اسمت و نامهٔ متنی رو بنویس.", "Write your name and the text letter first."), type: "error" })
    setPage(2)
  }
  return (
    <>
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerPopup showBar className={"mx-auto " + (expanded ? "h-[92dvh] max-w-4xl" : "max-w-md")}>
          <form onSubmit={send} className="contents">
            <DrawerHeader>
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-2">
                  <DrawerTitle className="text-xl">{en ? "A message for " + sofreh.name : "یه پیام برای " + sofreh.name}</DrawerTitle>
                  <DrawerDescription>{en ? "Your message stays sealed until sunset on Yalda night, December 21, and only " + sofreh.name + " will read it." : "پیامت تا غروب ۳۰ آذر، شب یلدا، قفله و فقط خود " + sofreh.name + " می‌خونه‌اش."}</DrawerDescription>
                  {hasSecondPage && (
                    <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground" aria-label={t("صفحهٔ " + num(page) + " از " + num(2), "Page " + page + " of 2")}>
                      <span className={"h-1.5 flex-1 rounded-full " + (page >= 1 ? "bg-gold" : "bg-muted")} />
                      <span className={"h-1.5 flex-1 rounded-full " + (page >= 2 ? "bg-gold" : "bg-muted")} />
                      <span className="tabular-nums">{num(page)} / {num(2)}</span>
                    </div>
                  )}
                </div>
                {expandButton}
              </div>
            </DrawerHeader>
            <DrawerPanel className="space-y-3">
              {page === 1 && (
                <>
              <section className="space-y-2 rounded-2xl border bg-muted/40 p-3">
                <h3 className="flex items-center gap-2 text-sm font-bold"><span className="grid size-5 place-items-center rounded-full bg-gold/20 text-xs text-gold">{num(1)}</span>{t("اسمت", "Your name")}</h3>
                <Label htmlFor="guest" className="sr-only">{t("اسمت", "Your name")}</Label>
                <Input id="guest" required maxLength={LIMITS.name} value={guest} onChange={(e) => setGuest(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && hasSecondPage) { e.preventDefault(); goNext() } }} className="h-11 bg-background text-base" autoComplete="given-name" />
              </section>
              <section className="space-y-2 rounded-2xl border bg-muted/40 p-3">
                <div className="flex items-baseline justify-between">
                  <h3 className="flex items-center gap-2 text-sm font-bold"><span className="grid size-5 place-items-center rounded-full bg-gold/20 text-xs text-gold">{num(2)}</span><Label htmlFor="message">{t("نامهٔ متنی", "Text letter")}</Label></h3>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {num([...message].length)} / {num(LIMITS.message)}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">{t("پیامت رو اینجا بنویس.", "Write your message here.")}</p>
                <Textarea id="message" required maxLength={LIMITS.message} value={message} onChange={(e) => setMessage(e.target.value)} className={messageBox + " bg-background"} />
              </section>
                </>
              )}
              <input ref={honey} tabIndex={-1} autoComplete="off" aria-hidden className="absolute h-0 w-0 opacity-0" />
              {page === 2 && (recorder || video.box || filePicker) && (
                <section className="space-y-4 rounded-2xl border bg-muted/40 p-3">
                  <div className="space-y-1">
                    <h3 className="flex items-center gap-2 text-sm font-bold"><span className="grid size-5 place-items-center rounded-full bg-gold/20 text-xs text-gold">{num(3)}</span>{t("نامهٔ غیرمتنی (اختیاری)", "Non-text letter (optional)")}</h3>
                    <p className="text-xs text-muted-foreground">{t("صدا، ویدیو یا عکس هم می‌تونی کنار نامه‌ت بذاری.", "You can also add a voice note, video or picture beside your letter.")}</p>
                  </div>
                  {recorder}
                  {video.box}
                  {filePicker}
                </section>
              )}
              {page !== 2 || draft.kind !== "divan" ? null : fal ? (
                <div className="mb-3 flex items-center gap-3 rounded-xl border bg-muted p-3">
                  <ItemArt kind="divan" className="w-10 shrink-0" />
                  <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setFalOpen(true)}>
                    <span className="block text-sm font-bold">{en ? "A Hafez fal for " + sofreh.name : "فال حافظ برای " + sofreh.name}</span>
                    <span className="block truncate text-sm text-muted-foreground">{fal.couplets[0]?.[0]}</span>
                  </button>
                  <Button type="button" variant="ghost" size="icon" aria-label={t("برداشتن فال", "Remove the fal")} onClick={() => setFal(null)}>
                    <XIcon />
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="outline" size="xl" className="mb-3 w-full" loading={busy === "fal"} onClick={getFal}>
                  <BookOpenIcon />
                  {t("فال حافظ بگیر", "Draw a Hafez fal")}
                </Button>
              )}
            </DrawerPanel>
            <DrawerFooter>
              {hasSecondPage && page === 1 ? (
                <Button type="button" size="xl" className="w-full" onClick={goNext}>
                  {t("ادامه", "Continue")}
                </Button>
              ) : hasSecondPage ? (
                <div className="flex w-full gap-2">
                  <Button type="button" variant="outline" size="xl" className="shrink-0" disabled={video.busy || busy === "send"} onClick={() => setPage(1)}>
                    {t("برگشت", "Back")}
                  </Button>
                  <Button type="submit" size="xl" className="flex-1" disabled={video.busy} loading={busy === "send"}>
                    {t("بذار روی سفره", "Place it on the sofreh")}
                  </Button>
                </div>
              ) : (
                <Button type="submit" size="xl" className="w-full" disabled={video.busy} loading={busy === "send"}>
                  {t("بذار روی سفره", "Place it on the sofreh")}
                </Button>
              )}
            </DrawerFooter>
          </form>
        </DrawerPopup>
      </Drawer>
      {falDrawer}
    </>
  )
}

export function FalDrawer({ ghazal, open, onOpenChange, note, animate }: { ghazal: Ghazal | null; open: boolean; onOpenChange: (o: boolean) => void; note?: string; animate?: boolean }) {
  const { en, t } = useLang()
  return (
    <Drawer open={open && !!ghazal} onOpenChange={onOpenChange}>
      <DrawerPopup showBar className="mx-auto max-h-[88dvh] max-w-md lg:max-w-3xl">
        <DrawerHeader className="text-center">
          <DrawerTitle className="text-xl">{t("فال حافظ", "Hafez fal")}</DrawerTitle>
          {note && <DrawerDescription>{note}</DrawerDescription>}
        </DrawerHeader>
        <DrawerPanel>{ghazal && <FalView key={ghazal.id + String(open)} ghazal={ghazal} animate={animate} en={en} />}</DrawerPanel>
        <DrawerFooter>
          <DrawerClose render={<Button size="xl" variant="secondary" className="w-full" />}>{t("باشه", "OK")}</DrawerClose>
        </DrawerFooter>
      </DrawerPopup>
    </Drawer>
  )
}

function SidePanel({ title, children, className }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={(className ? className + " " : "") + "rounded-2xl border bg-card p-5"}>
      {title && <h2 className="mb-4 text-xl font-bold">{title}</h2>}
      {children}
    </div>
  )
}

function ItemGrid({ onPick, unlocked, allowPaid, paidFree, prices, itemConfig }: { onPick: (k: ItemKind) => void; unlocked?: Partial<Record<ItemKind, unknown>>; allowPaid?: boolean; paidFree?: boolean; prices: PaidPrices; itemConfig?: ItemConfigEntry[] }) {
  const { en, t, num } = useLang()
  const [paidHelpOpen, setPaidHelpOpen] = useState(false)
  // Admin config decides order, names and which items show at all;
  // without it (old cached shell) fall back to the built-in catalog.
  // Disabled items never reach the picker, paid or free; the admin
  // session (paidFree) still sees them so Hadi can test.
  const entries: ItemConfigEntry[] = itemConfig?.length
    ? [...itemConfig].sort((a, b) => a.order - b.order)
    : (Object.keys(ITEMS) as ItemKind[]).map((kind, order) => ({ kind, name: ITEMS[kind], enabled: true, order }))
  const visible = entries.filter((e) => e.enabled || paidFree)
  const nameOf = (k: ItemKind) => (en ? ITEMS_EN[k] : (entries.find((e) => e.kind === k)?.name ?? ITEMS[k]))
  const artRevOf = (k: ItemKind) => entries.find((e) => e.kind === k)?.artRev
  // Paid gifts first (when they are allowed), cheapest first: the RTL
  // grid lays them out right to left, so the lowest price sits rightmost.
  const paid = visible.filter((e) => prices[e.kind]).map((e) => e.kind).sort((a, b) => (prices[a] ?? 0) - (prices[b] ?? 0))
  const shownPaid = allowPaid && !en ? paid : []
  const free = visible.filter((e) => !prices[e.kind]).map((e) => e.kind)
  const tile = (k: ItemKind) => (
    <button
      key={k}
      type="button"
      className="relative space-y-1 rounded-xl p-1.5 text-center outline-none transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => onPick(k)}
    >
      <ItemArt kind={k} artRev={artRevOf(k)} className="item-shadow mx-auto block w-14" />
      <span className="block text-xs leading-5 text-foreground/90">{nameOf(k)}</span>
      {prices[k] && (
        <span className="mx-auto flex w-fit items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-400">
          {!unlocked?.[k] && !paidFree && <LockIcon className="size-3" />}
          {paidFree ? t("رایگان برای تو", "Free for you") : num(prices[k] ?? 0) + t(" تومان", " Toman")}
        </span>
      )}
    </button>
  )
  return (
    <div className="space-y-4">
      {shownPaid.length > 0 && (
        <section>
          <div className="relative mb-2 flex items-center gap-1.5">
            <h3 className="text-xs font-bold text-amber-600 dark:text-amber-400">{t("چیدنی‌های خاص", "Special items")}</h3>
            <button
              type="button"
              aria-label={t("توضیح هزینه چیدنی‌های خاص", "About the cost of special items")}
              aria-expanded={paidHelpOpen}
              className="grid size-5 place-items-center rounded-full text-amber-600/80 outline-none transition hover:bg-amber-500/15 hover:text-amber-600 focus-visible:ring-2 focus-visible:ring-ring dark:text-amber-400/80 dark:hover:text-amber-400"
              onClick={() => setPaidHelpOpen((o) => !o)}
            >
              <CircleHelpIcon className="size-4" />
            </button>
            {paidHelpOpen && (
              <p role="tooltip" className="absolute start-0 top-full z-20 mt-1.5 w-64 max-w-[80vw] rounded-lg bg-foreground px-3 py-2 text-xs leading-5 text-background shadow-lg">
                {t("هزینه‌ای که پرداخت می‌کنید برای صاحب سفره نیست، برای خود سایته.", "What you pay is not for the sofreh owner, it is for the site itself.")}
              </p>
            )}
          </div>
          <div className="grid grid-cols-3 gap-x-2 gap-y-4">{shownPaid.map(tile)}</div>
        </section>
      )}
      <section>
        {shownPaid.length > 0 && <h3 className="mb-2 text-xs font-bold text-muted-foreground">{t("چیدنی‌های معمولی", "Regular items")}</h3>}
        <div className="grid grid-cols-3 gap-x-2 gap-y-4">{free.map(tile)}</div>
      </section>
    </div>
  )
}

// «ویرایش نامه‌ام»: the guest rewrites or appends to their own letter
// (and name), and deletes/replaces its voice note and picture, until
// unlock. Everything new is sealed in this browser to the owner
// public key, exactly like placement. Prefill comes from the copy
// kept on this device at placement; without it the guest appends a
// new chunk instead of replacing a letter they cannot read back.
function EditLetter({ open, onOpenChange, mineId, sofreh, initialGuest, desktop, allowFile, allowVideo, allowAudio, hasVideo, hasAudio, hasFile, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; mineId: string; sofreh: Sofreh; initialGuest: string; desktop: boolean; allowFile?: boolean; allowVideo?: boolean; allowAudio?: boolean; hasVideo: boolean; hasAudio: boolean; hasFile: boolean; onSaved: (guest: string, hasVideo: boolean, hasAudio: boolean, hasFile: boolean) => void }) {
  const { t, num, size, err } = useLang()
  const beginMutation = useBeginBoardMutation()
  const [guest, setGuest] = useState("")
  const [message, setMessage] = useState("")
  const [hadSaved, setHadSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [audioDelete, setAudioDelete] = useState(false)
  const [fileDelete, setFileDelete] = useState(false)
  const [newFile, setNewFile] = useState<File | null>(null)
  const [newFileUrl, setNewFileUrl] = useState<string | null>(null)
  const imgRef = useRef<HTMLInputElement>(null)
  const [recState, setRecState] = useState<"idle" | "recording" | "done">("idle")
  const [recBlob, setRecBlob] = useState<Blob | null>(null)
  const [recMime, setRecMime] = useState("")
  const [recSecs, setRecSecs] = useState(0)
  const [recBytes, setRecBytes] = useState(0)
  const [recUrl, setRecUrl] = useState<string | null>(null)
  const recRef = useRef<MediaRecorder | null>(null)
  const recStream = useRef<MediaStream | null>(null)
  const recChunks = useRef<Blob[]>([])
  const recTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const recSecsRef = useRef(0)
  const recDiscard = useRef(false)

  useEffect(() => {
    if (!open) return
    const saved = readSavedLetter(mineId)
    setHadSaved(!!saved)
    setGuest(saved?.guest || initialGuest)
    setMessage(saved?.message ?? "")
    setAudioDelete(false)
    setFileDelete(false)
    setNewFile(null)
    discardRec()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mineId])

  useEffect(() => {
    if (!recBlob) return
    const url = URL.createObjectURL(recBlob)
    setRecUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [recBlob])

  useEffect(() => {
    if (!newFile) {
      setNewFileUrl(null)
      return
    }
    const url = URL.createObjectURL(newFile)
    setNewFileUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [newFile])

  function pickFile(f: File | null) {
    if (f && !f.type.startsWith("image/")) return toastManager.add({ title: t("فقط عکس می‌تونی ضمیمه کنی.", "You can only attach a picture."), type: "error" })
    if (f && f.size > MAX_PIC) return toastManager.add({ title: t("عکس باید کمتر از ۱ مگابایت باشه.", "The picture must be under 1 MB."), type: "error" })
    setNewFile(f)
    if (f) setFileDelete(false)
  }

  function stopRec(tooBig: boolean) {
    if (tooBig) {
      recDiscard.current = true
      toastManager.add({ title: t("صدا بیشتر از ۵ مگابایت شد.", "The voice note went over 5 MB."), type: "error" })
    }
    const rec = recRef.current
    if (rec && rec.state !== "inactive") {
      rec.stop()
      return
    }
    if (recTimer.current) clearInterval(recTimer.current)
    recTimer.current = null
    recStream.current?.getTracks().forEach((t) => t.stop())
    recStream.current = null
  }

  useEffect(() => {
    if (!open) stopRec(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function startRec() {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      toastManager.add({ title: t("این مرورگر ضبط صدا رو پشتیبانی نمی‌کنه.", "This browser does not support voice recording."), type: "error" })
      return
    }
    let mime = ""
    for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]) {
      if (MediaRecorder.isTypeSupported(m)) {
        mime = m
        break
      }
    }
    if (!mime) return toastManager.add({ title: t("این مرورگر ضبط صدا رو پشتیبانی نمی‌کنه.", "This browser does not support voice recording."), type: "error" })
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: RECORDING_AUDIO_CONSTRAINTS })
    } catch (e) {
      const name = (e as Error)?.name
      if (name === "NotAllowedError") toastManager.add({ title: t("دسترسی به میکروفون رد شده. تو تنظیمات مرورگر، برای این سایت میکروفون رو فعال کن.", "Microphone access was denied. Allow the microphone for this site in your browser settings."), type: "error" })
      else if (name === "NotFoundError") toastManager.add({ title: t("میکروفونی پیدا نشد.", "No microphone was found."), type: "error" })
      else toastManager.add({ title: t("به میکروفون دسترسی ندادید.", "Microphone access was not granted."), type: "error" })
      return
    }
    recStream.current = stream
    recChunks.current = []
    recDiscard.current = false
    recSecsRef.current = 0
    const rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: VOICE_AUDIO_BITS_PER_SECOND })
    recRef.current = rec
    rec.ondataavailable = (e) => {
      if (!e.data.size) return
      recChunks.current.push(e.data)
      const total = recChunks.current.reduce((n, c) => n + c.size, 0)
      setRecBytes(total)
      if (total > MAX_AUDIO_RAW) stopRec(true)
    }
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop())
      recStream.current = null
      if (recTimer.current) clearInterval(recTimer.current)
      recTimer.current = null
      if (recDiscard.current) {
        recDiscard.current = false
        recChunks.current = []
        setRecBlob(null)
        setRecMime("")
        setRecState("idle")
        return
      }
      const blob = new Blob(recChunks.current, { type: mime })
      if (!(await validateAudioBlob(blob))) {
        recChunks.current = []
        setRecBlob(null)
        setRecMime("")
        setRecState("idle")
        toastManager.add({ title: t("صدای ضبط‌شده معتبر نیست. دوباره ضبط کن.", "That recording is not valid. Record it again."), type: "error" })
        return
      }
      setRecMime(mime)
      setRecBlob(blob)
      setAudioDelete(false)
      setRecState("done")
    }
    rec.start(250)
    setRecSecs(0)
    setRecBytes(0)
    setRecState("recording")
    recTimer.current = setInterval(() => {
      recSecsRef.current += 1
      setRecSecs(recSecsRef.current)
      if (recSecsRef.current >= 480) stopRec(false)
    }, 1000)
  }

  function discardRec() {
    setRecBlob(null)
    setRecMime("")
    setRecSecs(0)
    setRecBytes(0)
    setRecState("idle")
  }

  const video = useVideoMessage(t, open, sofreh.pubKey, allowVideo, busy || recState === "recording", hasVideo)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (busy || video.busy) return
    if (hadSaved && !message.trim()) return toastManager.add({ title: t("یه پیام بنویس.", "Write a message."), type: "error" })
    const mutation = beginMutation()
    if (!mutation) return
    try {
      setBusy(true)
      const form = new FormData()
      form.append("guest", guest.trim())
      if (hadSaved) {
        if (sofreh.pubKey) form.append("enc", JSON.stringify(await seal(sofreh.pubKey, message.trim())))
        else form.append("message", message.trim())
      } else if (message.trim()) {
        if (sofreh.pubKey) form.append("appendEnc", JSON.stringify(await seal(sofreh.pubKey, message.trim())))
        else form.append("appendMessage", message.trim())
      }
      form.append("videoAction", video.action)
      await video.append(form)
      form.append("audioAction", recBlob ? "replace" : audioDelete ? "delete" : "keep")
      if (recBlob && sofreh.pubKey) {
        const sealed = await sealBytes(sofreh.pubKey, new Uint8Array(await recBlob.arrayBuffer()))
        form.append("audio", new File([sealed.ct], "audio.bin", { type: "application/octet-stream" }))
        form.append("audioEnc", JSON.stringify({ epk: sealed.epk, iv: sealed.iv, mime: recMime }))
      }
      form.append("fileAction", newFile ? "replace" : fileDelete ? "delete" : "keep")
      if (newFile && sofreh.pubKey) {
        const sealedFile = await sealFile(sofreh.pubKey, new Uint8Array(await newFile.arrayBuffer()), {
          name: newFile.name.slice(0, 200),
          mime: newFile.type || "application/octet-stream",
          size: newFile.size,
        })
        form.append("file", new File([sealedFile.ct], "file.bin", { type: "application/octet-stream" }))
        form.append("fileEnc", JSON.stringify(sealedFile.fileEnc))
      }
      const res = await fetch("/api/item/" + mineId + "/letter", { method: "PATCH", signal: mutation.signal, body: form }).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (mutation.signal.aborted) return
      if (!res?.ok) return toastManager.add({ title: err(data?.error, "اینترنت قطع شد، دوباره امتحان کن.", "The connection dropped. Try again."), type: "error" })
      if (hadSaved) writeSavedLetter(mineId, guest.trim(), message.trim())
      onSaved(guest.trim(), !!data.hasVideo, !!data.hasAudio, !!data.hasFile)
      onOpenChange(false)
      toastManager.add({ title: t("نامه‌ات ویرایش شد.", "Your letter was updated."), type: "success" })
    } catch {
      if (!mutation.signal.aborted) toastManager.add({ title: t("اینترنت قطع شد، دوباره امتحان کن.", "The connection dropped. Try again."), type: "error" })
    } finally {
      mutation.finish()
      if (!mutation.signal.aborted) setBusy(false)
    }
  }

  const voiceBox = !sofreh.pubKey ? null : (
    <div className="space-y-2">
      <Label>{t("پیام صوتی", "Voice message")}</Label>
      {recState === "recording" ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          <p className="text-sm font-bold tabular-nums">{t("در حال ضبط", "Recording")} · {num(recSecs)}{t(" ثانیه", " seconds")} · {size(recBytes)}</p>
          <Button type="button" variant="outline" size="xl" className="w-full" onClick={() => stopRec(false)}>
            <SquareIcon />
            {t("توقف", "Stop")}
          </Button>
        </div>
      ) : recState === "done" && recBlob && recUrl ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          <audio controls src={recUrl} className="w-full" />
          <p className="text-xs text-muted-foreground">{num(recSecs)}{t(" ثانیه", " seconds")} · {size(recBlob.size)}{hasAudio ? t(" · جای صدای قبلی رو می‌گیره", " · replaces your previous voice message") : ""}</p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="xl" className="flex-1" onClick={discardRec}>
              <RotateCcwIcon />
              {t("دوباره ضبط کن", "Record again")}
            </Button>
            <Button type="button" variant="ghost" size="xl" className="flex-1 text-destructive-foreground" onClick={discardRec}>
              <Trash2Icon />
              {t("حذف صدای تازه", "Delete the new recording")}
            </Button>
          </div>
        </div>
      ) : hasAudio && audioDelete ? (
        <div className="flex items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
          <p className="min-w-0 flex-1 text-sm font-bold">{t("پیام صوتی‌ات حذف می‌شه.", "Your voice message will be deleted.")}</p>
          <Button type="button" variant="outline" size="xl" onClick={() => setAudioDelete(false)}>
            {t("نگهش دار", "Keep it")}
          </Button>
        </div>
      ) : hasAudio ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          <p className="text-sm font-bold">{t("یه پیام صوتی گذاشتی.", "You added a voice message.")}</p>
          <div className="flex gap-2">
            {allowAudio && (
              <Button type="button" variant="outline" size="xl" className="flex-1" disabled={video.busy} onClick={startRec}>
                <MicIcon />
                {t("دوباره ضبط کن", "Record again")}
              </Button>
            )}
            <Button type="button" variant="ghost" size="xl" className="flex-1 text-destructive-foreground" onClick={() => setAudioDelete(true)}>
              <Trash2Icon />
              {t("حذف صدا", "Delete voice message")}
            </Button>
          </div>
        </div>
      ) : allowAudio ? (
        <Button type="button" variant="outline" size="xl" className="w-full" disabled={video.busy} onClick={startRec}>
          <MicIcon />
          {t("ضبط صدا", "Record a voice message")}
        </Button>
      ) : null}
    </div>
  )

  const picBox = !sofreh.pubKey ? null : (
    <div className="space-y-2">
      <Label>{t("عکس ضمیمه", "Attached picture")}</Label>
      <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={(e) => { pickFile(e.target.files?.[0] ?? null); e.target.value = "" }} />
      {newFile ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          {newFileUrl && <img src={newFileUrl} alt={newFile.name} className="mx-auto max-h-28 w-auto max-w-full rounded-lg border object-contain" />}
          <div className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate text-sm font-bold">{newFile.name}</span>
            <span className="shrink-0 text-sm text-muted-foreground">{size(newFile.size)}</span>
            <Button type="button" variant="ghost" size="icon" aria-label={t("برداشتن عکس", "Remove picture")} onClick={() => setNewFile(null)}>
              <XIcon />
            </Button>
          </div>
          {hasFile && <p className="text-xs text-muted-foreground">{t("جای عکس قبلی رو می‌گیره.", "It replaces your previous picture.")}</p>}
        </div>
      ) : hasFile && fileDelete ? (
        <div className="flex items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
          <p className="min-w-0 flex-1 text-sm font-bold">{t("عکس ضمیمه‌ات حذف می‌شه.", "Your attached picture will be deleted.")}</p>
          <Button type="button" variant="outline" size="xl" onClick={() => setFileDelete(false)}>
            {t("نگهش دار", "Keep it")}
          </Button>
        </div>
      ) : hasFile ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          <p className="text-sm font-bold">{t("یه عکس ضمیمه کردی.", "You attached a picture.")}</p>
          <div className="flex gap-2">
            {allowFile && (
              <Button type="button" variant="outline" size="xl" className="flex-1" onClick={() => imgRef.current?.click()}>
                <ImageIcon />
                {t("عوضش کن", "Change it")}
              </Button>
            )}
            <Button type="button" variant="ghost" size="xl" className="flex-1 text-destructive-foreground" onClick={() => setFileDelete(true)}>
              <Trash2Icon />
              {t("حذف عکس", "Delete picture")}
            </Button>
          </div>
        </div>
      ) : allowFile ? (
        <Button type="button" variant="outline" size="xl" className="w-full" onClick={() => imgRef.current?.click()}>
          <ImageIcon />
          {t("انتخاب عکس", "Choose a picture")}
        </Button>
      ) : null}
    </div>
  )

  const form = (
    <form onSubmit={save} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="edit-guest">{t("اسمت", "Your name")}</Label>
        <Input id="edit-guest" required maxLength={LIMITS.name} value={guest} onChange={(e) => setGuest(e.target.value)} className="h-11 text-base" autoComplete="given-name" />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="edit-message">{hadSaved ? t("پیامت", "Your message") : t("به نامه‌ات اضافه کن", "Add to your letter")}</Label>
          <span className="text-xs text-muted-foreground tabular-nums">
            {num([...message].length)} / {num(LIMITS.message)}
          </span>
        </div>
        <Textarea id="edit-message" required={hadSaved} maxLength={LIMITS.message} value={message} onChange={(e) => setMessage(e.target.value)} className="min-h-36 text-base leading-7" placeholder={hadSaved ? undefined : t("هرچی می‌خوای به نامه‌ات اضافه کن…", "Anything you want to add to your letter…")} />
      </div>
      {!hadSaved && <p className="text-sm leading-6 text-muted-foreground">{t("متن قبلی نامه‌ات روی این گوشی نیست؛ چیزی که اینجا بنویسی به آخر نامه‌ات اضافه می‌شه و قبلی پاک نمی‌شه.", "Your earlier letter is not on this device. What you write here is added to the end of it, and the earlier part is not erased.")}</p>}
      {voiceBox}
      {video.box}
      {picBox}
      <p className="text-sm leading-6 text-muted-foreground">{t("تا شب یلدا که نامه‌ها باز بشن می‌تونی ویرایشش کنی.", "You can edit it until the letters open on Yalda night.")}</p>
      <div className="flex gap-2">
        <Button type="button" size="xl" variant="outline" className="flex-1" onClick={() => onOpenChange(false)}>
          {t("بیخیال", "Never mind")}
        </Button>
        <Button type="submit" size="xl" className="flex-1" disabled={video.busy} loading={busy}>
          {t("ذخیره کن", "Save")}
        </Button>
      </div>
    </form>
  )

  if (desktop)
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogPopup className="max-h-[90dvh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-xl">{t("ویرایش نامه‌ام", "Edit my letter")}</DialogTitle>
          </DialogHeader>
          {form}
        </DialogPopup>
      </Dialog>
    )
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerPopup showBar className="mx-auto max-w-md">
        <DrawerHeader>
          <DrawerTitle className="text-xl">{t("ویرایش نامه‌ام", "Edit my letter")}</DrawerTitle>
        </DrawerHeader>
        <div className="max-h-[78dvh] overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{form}</div>
      </DrawerPopup>
    </Drawer>
  )
}

// «حذف چیدنی‌ام»: the confirm replaces the button in place (in the done
// sheet it takes over the whole sheet), never a separate dialog. Only
// ever rendered for the caller's own item (mineId comes from the
// guest-cookie bootstrap).
function DeleteMineConfirm({ mineId, onDeleted, onCancel }: { mineId: string; onDeleted: () => void; onCancel: () => void }) {
  const { t, err } = useLang()
  const beginMutation = useBeginBoardMutation()
  const [busy, setBusy] = useState(false)

  async function confirm() {
    const mutation = beginMutation()
    if (!mutation) return
    try {
      setBusy(true)
      const res = await fetch("/api/item/" + mineId, { method: "DELETE", signal: mutation.signal }).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (mutation.signal.aborted) return
      if (!res?.ok) return toastManager.add({ title: err(data?.error, "حذف نشد، دوباره امتحان کن.", "It was not deleted. Try again."), type: "error" })
      onDeleted()
      toastManager.add({ title: t("چیدنی‌ت حذف شد. می‌تونی دوباره بچینی.", "Your item was deleted. You can place another one."), type: "success" })
    } catch {
      if (!mutation.signal.aborted) toastManager.add({ title: t("اینترنت قطع شد، دوباره امتحان کن.", "The connection dropped. Try again."), type: "error" })
    } finally {
      mutation.finish()
      if (!mutation.signal.aborted) setBusy(false)
    }
  }

  return (
    <div className="flex gap-2">
      <Button variant="outline" size="xl" className="flex-1" disabled={busy} onClick={onCancel}>
        {t("نه، نگهش دار", "No, keep it")}
      </Button>
      <Button variant="destructive" size="xl" className="flex-1" loading={busy} onClick={confirm}>
        {t("آره، حذف کن", "Yes, delete it")}
      </Button>
    </div>
  )
}

// The guest's own-item actions as one quiet row under the single
// primary button, instead of a stack of full-width buttons: edit,
// move («جابه‌جاش کن», no timer until pressed; moveDeadline counts down
// after), and delete. Delete confirms in a box under the row.
function QuietMineActions({ mineId, canMove, moveDeadline, moveStarting, canEdit, onMove, onEdit, onDeleted }: { mineId: string; canMove: boolean; moveDeadline: number | null; moveStarting?: boolean; canEdit?: boolean; onMove: () => void; onEdit: () => void; onDeleted: () => void }) {
  const { t, en } = useLang()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const chip = "h-10 flex-1 rounded-xl px-2 text-sm"
  return (
    <div className="w-full">
      <div className="flex gap-2">
        {canEdit && (
          <Button variant="outline" className={chip} onClick={onEdit}>
            <PencilIcon className="size-4" />
            {t("ویرایش نامه‌ام", "Edit my letter")}
          </Button>
        )}
        {canMove && (
          <Button variant="outline" className={chip} loading={moveStarting} onClick={onMove}>
            <MoveCountdown deadline={moveDeadline} en={en} />
          </Button>
        )}
        <Button variant="ghost" className={chip + " text-destructive-foreground"} onClick={() => setDeleteOpen((o) => !o)}>
          <Trash2Icon className="size-4" />
          {t("حذف چیدنی‌ام", "Delete my item")}
        </Button>
      </div>
      {deleteOpen && (
        <div className="mt-2 space-y-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-3">
          <p className="text-center text-[15px] leading-7">{t("چیدنی‌ت با پیامت برای همیشه پاک می‌شه و برنمی‌گرده.", "Your item and its message will be deleted for good.")}</p>
          <DeleteMineConfirm mineId={mineId} onDeleted={onDeleted} onCancel={() => setDeleteOpen(false)} />
        </div>
      )}
    </div>
  )
}

function DonateButton({ compact = false }: { compact?: boolean }) {
  const { t } = useLang()
  return (
    <Button
      size={compact ? "sm" : "xl"}
      variant="outline"
      className={compact ? "flex h-9 shrink-0 border-gold/50 bg-gold/10 px-3 text-sm text-gold hover:bg-gold/20 hover:text-gold" : "flex h-11 w-full border-gold/50 bg-gold/10 text-gold hover:bg-gold/20 hover:text-gold"}
      render={<a href="https://daramet.com/decomysofreh" target="_blank" rel="noopener noreferrer" />}
    >
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-5" aria-hidden="true">
        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
      </svg>
      {t("دونیت به سایت", "Donate to the site")}
    </Button>
  )
}

function Actions({ mineId, canMove, moveDeadline, canPlaceMore, canEdit, onMove, onPick, createHref, onDeleted, onEdit }: { mineId: string | null; canMove: boolean; moveDeadline: number | null; canPlaceMore?: boolean; canEdit?: boolean; onMove: () => void; onPick: () => void; createHref: string; onDeleted: () => void; onEdit: () => void }) {
  const { t } = useLang()
  return (
    <div className="flex flex-col gap-2">
      {mineId && !canPlaceMore ? (
        <Button size="xl" className="w-full" render={<Link href={createHref} prefetch={false} />}>
          {t("سفره خودتو بنداز", "Make your own sofreh")}
        </Button>
      ) : (
        <Button size="xl" className="w-full" onClick={onPick}>
          {t("یه چیزی بذار روی سفره", "Place something on the sofreh")}
        </Button>
      )}
      {mineId && <QuietMineActions mineId={mineId} canMove={canMove} moveDeadline={moveDeadline} canEdit={canEdit} onMove={onMove} onEdit={onEdit} onDeleted={onDeleted} />}
      {(!mineId || canPlaceMore) && (
        <Button variant="link" className="h-8 text-muted-foreground" render={<Link href={createHref} prefetch={false} />}>
          {t("سفره خودتو بنداز", "Make your own sofreh")}
        </Button>
      )}
    </div>
  )
}
