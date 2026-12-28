import { useVideoMessage } from "../video-message"
import { useBeginBoardMutation } from "./use-board-sync"
import { useVoiceRecorder } from "./use-voice-recorder"
import { BookOpenIcon, ImageIcon, Maximize2Icon, MicIcon, Minimize2Icon, RotateCcwIcon, SquareIcon, XIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { ItemArt } from "@/components/art/items"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerDescription, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { toastManager } from "@/components/ui/toast"
import { LIMITS, type ItemKind, type Sofreh } from "@/lib/catalog"
import { MAX_AUDIO_RAW, MAX_PIC } from "@/lib/config"
import { seal, sealBytes, sealFile } from "@/lib/e2e"
import { readMySofreh } from "@/lib/my-sofreh"
import type { Ghazal } from "@/lib/types"
import { FalDrawer } from "./fal-drawer"
import { useLang } from "./language"
import { SidePanel } from "./side-panel"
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
  allowVideo,
  paidOrder,
  giftToken,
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
  const falRequest = useRef<AbortController | null>(null)

  const { pcmFallback, recordingPending, recState, recBlob, recMime, recSecs, recBytes, recUrl, startRec, stopRec, discardRec } = useVoiceRecorder(t, open && !!allowAudio && !!sofreh.pubKey)

  useEffect(() => {
    if (!open) {
      setPage(1)
      setFalOpen(false)
      setBusy((current) => current === "fal" ? null : current)
    }
    return () => {
      falRequest.current?.abort()
      falRequest.current = null
    }
  }, [open])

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

  // if this browser already made a sofreh, prefill the name with it
  useEffect(() => {
    const mine = readMySofreh()
    if (mine?.name) setGuest(mine.name.slice(0, LIMITS.name))
  }, [])

  async function getFal() {
    if (!open || busy || falRequest.current) return
    const controller = new AbortController()
    falRequest.current = controller
    setBusy("fal")
    const res = await fetch("/api/fal", { signal: controller.signal }).catch(() => null)
    const data = await res?.json().catch(() => null)
    if (controller.signal.aborted) return
    falRequest.current = null
    setBusy(null)
    if (!res?.ok) return toastManager.add({ title: err(data?.error, "اینترنت قطع شد، دوباره امتحان کن.", "The connection dropped. Try again."), type: "error" })
    setFal(data)
    setFalOpen(true)
  }

  const video = useVideoMessage(t, open, sofreh.pubKey, allowVideo, !!busy || recordingPending)

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (busy || video.busy || recordingPending) return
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
      {recState === "requesting" || recState === "finishing" ? (
        <p role="status" className="text-sm text-muted-foreground">
          {recState === "requesting"
            ? t("منتظر دسترسی به میکروفون…", "Waiting for microphone access…")
            : t("در حال آماده‌سازی صدا…", "Preparing the recording…")}
        </p>
      ) : recState === "recording" ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          <p className="text-sm font-bold tabular-nums">{t("در حال ضبط", "Recording")} · {num(recSecs)}{t(" ثانیه", " seconds")} · {size(recBytes)}</p>
          <Button type="button" variant="outline" size="xl" className="w-full" onClick={stopRec}>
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
          <Button type="button" variant="outline" size="xl" className="w-full" disabled={!!busy || video.busy || recordingPending} onClick={startRec}>
            <MicIcon />
            {t("ضبط صدا", "Record a voice message")}
          </Button>
          <p className="text-xs text-muted-foreground">{pcmFallback ? t("در این مرورگر حداکثر ۳۰ ثانیه.", "Up to 30 seconds in this browser.") : t("حداکثر ۵ مگابایت، حدود ۸ دقیقه.", "Up to 5 MB, about 8 minutes.")}</p>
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
                <Button type="button" variant="outline" size="xl" className="w-full" disabled={busy === "send"} loading={busy === "fal"} onClick={getFal}>
                  <BookOpenIcon />
                  {t("فال حافظ بگیر", "Draw a Hafez fal")}
                </Button>
              )}
            </div>

              <Button type="submit" size="xl" className="mt-3 w-full" disabled={!!busy || video.busy || recordingPending} loading={busy === "send"}>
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
      <Drawer open={open} onOpenChange={busy === "send" ? undefined : onOpenChange}>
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
                <Button type="button" variant="outline" size="xl" className="mb-3 w-full" disabled={busy === "send"} loading={busy === "fal"} onClick={getFal}>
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
                  <Button type="button" variant="outline" size="xl" className="shrink-0" disabled={!!busy || video.busy || recordingPending} onClick={() => setPage(1)}>
                    {t("برگشت", "Back")}
                  </Button>
                  <Button type="submit" size="xl" className="flex-1" disabled={!!busy || video.busy || recordingPending} loading={busy === "send"}>
                    {t("بذار روی سفره", "Place it on the sofreh")}
                  </Button>
                </div>
              ) : (
                <Button type="submit" size="xl" className="w-full" disabled={!!busy || video.busy || recordingPending} loading={busy === "send"}>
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
