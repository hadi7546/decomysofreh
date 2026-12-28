import type { Ghazal } from "@/lib/types"
import { SidePanel } from "./item-picker"
import { useGuestLanguage } from "../guest-language"
import { BookOpenIcon, ImageIcon, Maximize2Icon, MicIcon, Minimize2Icon, RotateCcwIcon, SquareIcon, XIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { ItemArt } from "@/components/art/items"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerDescription, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { toastManager } from "@/components/ui/toast"
import { LIMITS, type ItemKind, type PaidPrices, type Sofreh } from "@/lib/catalog"
import { MAX_AUDIO_RAW, MAX_PIC } from "@/lib/config"
import { seal, sealBytes, sealFile } from "@/lib/e2e"
import { readMySofreh } from "@/lib/my-sofreh"
import { validateAudioBlob } from "@/lib/filecheck"
import { FalDrawer } from "./fal-drawer"
import { writeSavedLetter } from "./storage"

export function WriteDrawer({
  open,
  onOpenChange,
  sofreh,
  draft,
  onDone,
  inline,
  allowFile,
  allowAudio,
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
  onDone: (id: string, guest: string, sofrehId: string, x: number, y: number, hasAudio: boolean, hasFile: boolean) => void
  inline?: boolean
  allowFile?: boolean
  allowAudio?: boolean
  paidOrder?: { id: string; token: string }
  giftToken?: string
  prices: PaidPrices
  expanded: boolean
  onExpandedChange: (v: boolean) => void
}) {
  const { t, size: humanSize, number: fa, en } = useGuestLanguage()
  const [guest, setGuest] = useState("")
  const [message, setMessage] = useState("")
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
      toastManager.add({ title: t("فقط عکس می‌تونی ضمیمه کنی."), type: "error" })
      return
    }
    if (f && f.size > MAX_PIC) {
      toastManager.add({ title: t("عکس باید کمتر از ۱ مگابایت باشه."), type: "error" })
      return
    }
    setFile(f)
  }

  function stopRec(tooBig: boolean) {
    if (tooBig) {
      recDiscard.current = true
      toastManager.add({ title: t("صدا بیشتر از ۱ مگابایت شد."), type: "error" })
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
    if (!open) stopRec(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open ])

  async function startRec() {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      toastManager.add({ title: t("این مرورگر ضبط صدا رو پشتیبانی نمی‌کنه."), type: "error" })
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
      toastManager.add({ title: t("این مرورگر ضبط صدا رو پشتیبانی نمی‌کنه."), type: "error" })
      return
    }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (e) {
      const name = (e as Error)?.name
      if (name === "NotAllowedError") toastManager.add({ title: t("دسترسی به میکروفون رد شده. تو تنظیمات مرورگر، برای این سایت میکروفون رو فعال کن."), type: "error" })
      else if (name === "NotFoundError") toastManager.add({ title: t("میکروفونی پیدا نشد."), type: "error" })
      else toastManager.add({ title: t("به میکروفون دسترسی ندادید."), type: "error" })
      return
    }
    recStream.current = stream
    recChunks.current = []
    recDiscard.current = false
    recSecsRef.current = 0
    const rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 16000 })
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
        toastManager.add({ title: t("صدای ضبط‌شده معتبر نیست. دوباره ضبط کن."), type: "error" })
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
    if (!res?.ok) return toastManager.add({ title: (en && data?.error ? "Something went wrong. Please try again." : data?.error) ?? t("اینترنت قطع شد، دوباره امتحان کن."), type: "error" })
    setFal(data)
    setFalOpen(true)
  }

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (file && file.size > MAX_PIC) return toastManager.add({ title: t("عکس باید کمتر از ۱ مگابایت باشه."), type: "error" })
    if (recBlob && recBlob.size > MAX_AUDIO_RAW) return toastManager.add({ title: t("صدا بیشتر از ۱ مگابایت شد."), type: "error" })
    setBusy("send")
    let res: Response | null
    const hasAudio = !!recBlob && !!sofreh.pubKey
    if (allowFile || hasAudio) {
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
      if (hasAudio && recBlob && sofreh.pubKey) {
        const sealed = await sealBytes(sofreh.pubKey, new Uint8Array(await recBlob.arrayBuffer()))
        form.append("audio", new File([sealed.ct], "audio.bin", { type: "application/octet-stream" }))
        form.append("audioEnc", JSON.stringify({ epk: sealed.epk, iv: sealed.iv, mime: recMime }))
      }
      res = await fetch("/api/sofreh/" + sofreh.id + "/items", { method: "POST", body: form }).catch(() => null)
    } else {
      res = await fetch("/api/sofreh/" + sofreh.id + "/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, guest, paidOrderId: paidOrder?.id, paidToken: paidOrder?.token, ...(giftToken ? { giftToken } : {}), ...(sofreh.pubKey ? { enc: await seal(sofreh.pubKey, message.trim()) } : { message }), falId: fal?.id ?? null, website: honey.current?.value }),
      }).catch(() => null)
    }
    const data = await res?.json().catch(() => null)
    setBusy(null)
    if (!res?.ok || !data?.id) return toastManager.add({ title: (en && data?.error ? "Something went wrong. Please try again." : data?.error) ?? t("اینترنت قطع شد، دوباره امتحان کن."), type: "error" })
    writeSavedLetter(data.id, guest.trim(), message.trim())
    onDone(data.id, guest.trim(), data.sofrehId ?? sofreh.id, data.x ?? draft.x, data.y ?? draft.y, hasAudio, !!(file && sofreh.pubKey))
  }

  // optional picture attach while the admin toggle is on; the
  // attachment is owner-only, like the letter
  const filePicker = !allowFile || !sofreh.pubKey ? null : (
    <div className="space-y-2">
      <Label>{t("یه عکس ضمیمه کن (اختیاری)")}</Label>
      <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={(e) => { pickFile(e.target.files?.[0] ?? null); e.target.value = "" }} />
      {file ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          {fileUrl && (
            <img src={fileUrl} alt={file.name} className="mx-auto max-h-28 w-auto max-w-full rounded-lg border object-contain" />
          )}
          <div className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate text-sm font-bold">{file.name}</span>
            <span className="shrink-0 text-sm text-muted-foreground">{humanSize(file.size)}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("برداشتن عکس")}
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
          {t("انتخاب عکس")}
        </Button>
      )}
      <p className="text-xs text-muted-foreground">{t("فقط عکس، حداکثر ۱ مگابایت.")}</p>
    </div>
  )

  // optional voice note, only on E2E sofrehs and only while the admin toggle is on; sealed in this browser, heard only by the owner after Yalda night
  const recorder = !sofreh.pubKey || !allowAudio ? null : (
    <div className="space-y-2">
      <Label>{t("یه پیام صوتی هم بذار (اختیاری)")}</Label>
      {recState === "recording" ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          <p className="text-sm font-bold tabular-nums">{t("در حال ضبط ·")} {fa(recSecs)} {t("ثانیه ·")} {humanSize(recBytes)}</p>
          <Button type="button" variant="outline" size="xl" className="w-full" onClick={() => stopRec(false)}>
            <SquareIcon />
            {t("توقف")}
          </Button>
        </div>
      ) : recState === "done" && recBlob && recUrl ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          <audio controls src={recUrl} className="w-full" />
          <p className="text-xs text-muted-foreground">
            {fa(recSecs)} {t("ثانیه ·")} {humanSize(recBlob.size)}
          </p>
          <Button type="button" variant="outline" size="xl" className="w-full" onClick={discardRec}>
            <RotateCcwIcon />
            {t("دوباره ضبط کن")}
          </Button>
        </div>
      ) : (
        <>
          <Button type="button" variant="outline" size="xl" className="w-full" onClick={startRec}>
            <MicIcon />
            {t("ضبط صدا")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("حداکثر ۱ مگابایت، حدود ۸ دقیقه.")}</p>
        </>
      )}
    </div>
  )

  const falDrawer = <FalDrawer ghazal={fal} open={falOpen} onOpenChange={setFalOpen} note={en ? `This poem will accompany your message to ${sofreh.name}.` : "این فال کنار پیامت برای " + sofreh.name + " می‌مونه."} animate />
  const expandButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="shrink-0"
      aria-label={expanded ? t("کوچک کردن فرم") : t("بزرگ کردن فرم")}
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
                <h2 className="text-xl font-bold">{t("یه پیام برای")} {sofreh.name}</h2>
                <p className="text-sm text-muted-foreground">{t("پیامت تا غروب ۳۰ آذر، شب یلدا، قفله و فقط خود")} {sofreh.name} {t("می‌خونه‌اش.")}</p>
              </div>
              {expandButton}
            </div>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="guest">{t("اسمت")}</Label>
                <Input id="guest" required maxLength={LIMITS.name} value={guest} onChange={(e) => setGuest(e.target.value)} className="h-11 text-base" autoComplete="given-name" />
              </div>
              <div className="space-y-2">
                <div className="flex items-baseline justify-between">
                  <Label htmlFor="message">{t("پیامت")}</Label>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {fa([...message].length)} / {fa(LIMITS.message)}
                  </span>
                </div>
                <Textarea id="message" required maxLength={LIMITS.message} value={message} onChange={(e) => setMessage(e.target.value)} className={messageBox} />
              </div>
              <input ref={honey} tabIndex={-1} autoComplete="off" aria-hidden className="absolute h-0 w-0 opacity-0" />
              {recorder}
              {filePicker}
              {draft.kind !== "divan" ? null : fal ? (
                <div className="flex items-center gap-3 rounded-xl border bg-muted p-3">
                  <ItemArt kind="divan" className="w-10 shrink-0" />
                  <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setFalOpen(true)}>
                    <span className="block text-sm font-bold">{t("فال حافظ برای")} {sofreh.name}</span>
                    <span className="block truncate text-sm text-muted-foreground">{fal.couplets[0]?.[0]}</span>
                  </button>
                  <Button type="button" variant="ghost" size="icon" aria-label={t("برداشتن فال")} onClick={() => setFal(null)}>
                    <XIcon />
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="outline" size="xl" className="w-full" loading={busy === "fal"} onClick={getFal}>
                  <BookOpenIcon />
                  {t("فال حافظ بگیر")}
                </Button>
              )}
            </div>

              <Button type="submit" size="xl" className="mt-3 w-full" loading={busy === "send"}>
                {t("بذار روی سفره")}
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
        <DrawerPopup showBar className={"mx-auto " + (expanded ? "h-[92dvh] max-w-4xl" : "max-w-md")}>
          <form onSubmit={send} className="contents">
            <DrawerHeader>
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-2">
                  <DrawerTitle className="text-xl">{t("یه پیام برای")} {sofreh.name}</DrawerTitle>
                  <DrawerDescription>{t("پیامت تا غروب ۳۰ آذر، شب یلدا، قفله و فقط خود")} {sofreh.name} {t("می‌خونه‌اش.")}</DrawerDescription>
                </div>
                {expandButton}
              </div>
            </DrawerHeader>
            <DrawerPanel className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="guest">{t("اسمت")}</Label>
                <Input id="guest" required maxLength={LIMITS.name} value={guest} onChange={(e) => setGuest(e.target.value)} className="h-11 text-base" autoComplete="given-name" />
              </div>
              <div className="space-y-2">
                <div className="flex items-baseline justify-between">
                  <Label htmlFor="message">{t("پیامت")}</Label>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {fa([...message].length)} / {fa(LIMITS.message)}
                  </span>
                </div>
                <Textarea id="message" required maxLength={LIMITS.message} value={message} onChange={(e) => setMessage(e.target.value)} className={messageBox} />
              </div>
              <input ref={honey} tabIndex={-1} autoComplete="off" aria-hidden className="absolute h-0 w-0 opacity-0" />
              {recorder}
              {filePicker}
              {draft.kind !== "divan" ? null : fal ? (
                <div className="mb-3 flex items-center gap-3 rounded-xl border bg-muted p-3">
                  <ItemArt kind="divan" className="w-10 shrink-0" />
                  <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setFalOpen(true)}>
                    <span className="block text-sm font-bold">{t("فال حافظ برای")} {sofreh.name}</span>
                    <span className="block truncate text-sm text-muted-foreground">{fal.couplets[0]?.[0]}</span>
                  </button>
                  <Button type="button" variant="ghost" size="icon" aria-label={t("برداشتن فال")} onClick={() => setFal(null)}>
                    <XIcon />
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="outline" size="xl" className="mb-3 w-full" loading={busy === "fal"} onClick={getFal}>
                  <BookOpenIcon />
                  {t("فال حافظ بگیر")}
                </Button>
              )}
            </DrawerPanel>
            <DrawerFooter>
              <Button type="submit" size="xl" className="w-full" loading={busy === "send"}>
                {t("بذار روی سفره")}
              </Button>
            </DrawerFooter>
          </form>
        </DrawerPopup>
      </Drawer>
      {falDrawer}
    </>
  )
}
