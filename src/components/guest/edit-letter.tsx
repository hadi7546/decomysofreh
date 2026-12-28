import { useGuestLanguage } from "../guest-language"
import { ImageIcon, MicIcon, RotateCcwIcon, SquareIcon, Trash2Icon, XIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogHeader, DialogPopup, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerHeader, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { toastManager } from "@/components/ui/toast"
import { LIMITS, type Sofreh } from "@/lib/catalog"
import { MAX_AUDIO_RAW, MAX_PIC } from "@/lib/config"
import { seal, sealBytes, sealFile } from "@/lib/e2e"
import { validateAudioBlob } from "@/lib/filecheck"
import { readSavedLetter, writeSavedLetter } from "./storage"

export function EditLetter({ open, onOpenChange, mineId, sofreh, initialGuest, desktop, allowFile, allowAudio, hasAudio, hasFile, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; mineId: string; sofreh: Sofreh; initialGuest: string; desktop: boolean; allowFile?: boolean; allowAudio?: boolean; hasAudio: boolean; hasFile: boolean; onSaved: (guest: string, hasAudio: boolean, hasFile: boolean) => void }) {
  const { t, number: fa, size: humanSize, en } = useGuestLanguage()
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
    if (f && !f.type.startsWith("image/")) return toastManager.add({ title: t("فقط عکس می‌تونی ضمیمه کنی."), type: "error" })
    if (f && f.size > MAX_PIC) return toastManager.add({ title: t("عکس باید کمتر از ۱ مگابایت باشه."), type: "error" })
    setNewFile(f)
    if (f) setFileDelete(false)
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
    if (!mime) return toastManager.add({ title: t("این مرورگر ضبط صدا رو پشتیبانی نمی‌کنه."), type: "error" })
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
        toastManager.add({ title: t("صدای ضبط‌شده معتبر نیست. دوباره ضبط کن."), type: "error" })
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

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    if (hadSaved && !message.trim()) return toastManager.add({ title: t("یه پیام بنویس."), type: "error" })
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
    const res = await fetch("/api/item/" + mineId + "/letter", { method: "PATCH", body: form }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok) return toastManager.add({ title: (en && data?.error ? "Something went wrong. Please try again." : data?.error) ?? t("اینترنت قطع شد، دوباره امتحان کن."), type: "error" })
    if (hadSaved) writeSavedLetter(mineId, guest.trim(), message.trim())
    onSaved(guest.trim(), !!data.hasAudio, !!data.hasFile)
    onOpenChange(false)
    toastManager.add({ title: t("نامه‌ات ویرایش شد."), type: "success" })
  }

  const voiceBox = !sofreh.pubKey ? null : (
    <div className="space-y-2">
      <Label>{t("پیام صوتی")}</Label>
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
          <p className="text-xs text-muted-foreground">{fa(recSecs)} {t("ثانیه ·")} {humanSize(recBlob.size)}{hasAudio ? t(" · جای صدای قبلی رو می‌گیره") : ""}</p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="xl" className="flex-1" onClick={discardRec}>
              <RotateCcwIcon />
              {t("دوباره ضبط کن")}
            </Button>
            <Button type="button" variant="ghost" size="xl" className="flex-1 text-destructive-foreground" onClick={discardRec}>
              <Trash2Icon />
              {t("حذف صدای تازه")}
            </Button>
          </div>
        </div>
      ) : hasAudio && audioDelete ? (
        <div className="flex items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
          <p className="min-w-0 flex-1 text-sm font-bold">{t("پیام صوتی‌ات حذف می‌شه.")}</p>
          <Button type="button" variant="outline" size="xl" onClick={() => setAudioDelete(false)}>
            {t("نگهش دار")}
          </Button>
        </div>
      ) : hasAudio ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          <p className="text-sm font-bold">{t("یه پیام صوتی گذاشتی.")}</p>
          <div className="flex gap-2">
            {allowAudio && (
              <Button type="button" variant="outline" size="xl" className="flex-1" onClick={startRec}>
                <MicIcon />
                {t("دوباره ضبط کن")}
              </Button>
            )}
            <Button type="button" variant="ghost" size="xl" className="flex-1 text-destructive-foreground" onClick={() => setAudioDelete(true)}>
              <Trash2Icon />
              {t("حذف صدا")}
            </Button>
          </div>
        </div>
      ) : allowAudio ? (
        <Button type="button" variant="outline" size="xl" className="w-full" onClick={startRec}>
          <MicIcon />
          {t("ضبط صدا")}
        </Button>
      ) : null}
    </div>
  )

  const picBox = !sofreh.pubKey ? null : (
    <div className="space-y-2">
      <Label>{t("عکس ضمیمه")}</Label>
      <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={(e) => { pickFile(e.target.files?.[0] ?? null); e.target.value = "" }} />
      {newFile ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          {newFileUrl && <img src={newFileUrl} alt={newFile.name} className="mx-auto max-h-28 w-auto max-w-full rounded-lg border object-contain" />}
          <div className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate text-sm font-bold">{newFile.name}</span>
            <span className="shrink-0 text-sm text-muted-foreground">{humanSize(newFile.size)}</span>
            <Button type="button" variant="ghost" size="icon" aria-label={t("برداشتن عکس")} onClick={() => setNewFile(null)}>
              <XIcon />
            </Button>
          </div>
          {hasFile && <p className="text-xs text-muted-foreground">{t("جای عکس قبلی رو می‌گیره.")}</p>}
        </div>
      ) : hasFile && fileDelete ? (
        <div className="flex items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
          <p className="min-w-0 flex-1 text-sm font-bold">{t("عکس ضمیمه‌ات حذف می‌شه.")}</p>
          <Button type="button" variant="outline" size="xl" onClick={() => setFileDelete(false)}>
            {t("نگهش دار")}
          </Button>
        </div>
      ) : hasFile ? (
        <div className="space-y-2 rounded-xl border bg-muted p-3">
          <p className="text-sm font-bold">{t("یه عکس ضمیمه کردی.")}</p>
          <div className="flex gap-2">
            {allowFile && (
              <Button type="button" variant="outline" size="xl" className="flex-1" onClick={() => imgRef.current?.click()}>
                <ImageIcon />
                {t("عوضش کن")}
              </Button>
            )}
            <Button type="button" variant="ghost" size="xl" className="flex-1 text-destructive-foreground" onClick={() => setFileDelete(true)}>
              <Trash2Icon />
              {t("حذف عکس")}
            </Button>
          </div>
        </div>
      ) : allowFile ? (
        <Button type="button" variant="outline" size="xl" className="w-full" onClick={() => imgRef.current?.click()}>
          <ImageIcon />
          {t("انتخاب عکس")}
        </Button>
      ) : null}
    </div>
  )

  const form = (
    <form onSubmit={save} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="edit-guest">{t("اسمت")}</Label>
        <Input id="edit-guest" required maxLength={LIMITS.name} value={guest} onChange={(e) => setGuest(e.target.value)} className="h-11 text-base" autoComplete="given-name" />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="edit-message">{hadSaved ? t("پیامت") : t("به نامه‌ات اضافه کن")}</Label>
          <span className="text-xs text-muted-foreground tabular-nums">
            {fa([...message].length)} / {fa(LIMITS.message)}
          </span>
        </div>
        <Textarea id="edit-message" required={hadSaved} maxLength={LIMITS.message} value={message} onChange={(e) => setMessage(e.target.value)} className="min-h-36 text-base leading-7" placeholder={hadSaved ? undefined : t("هرچی می‌خوای به نامه‌ات اضافه کن…")} />
      </div>
      {!hadSaved && <p className="text-sm leading-6 text-muted-foreground">{t("متن قبلی نامه‌ات روی این گوشی نیست؛ چیزی که اینجا بنویسی به آخر نامه‌ات اضافه می‌شه و قبلی پاک نمی‌شه.")}</p>}
      {voiceBox}
      {picBox}
      <p className="text-sm leading-6 text-muted-foreground">{t("تا شب یلدا که نامه‌ها باز بشن می‌تونی ویرایشش کنی.")}</p>
      <div className="flex gap-2">
        <Button type="button" size="xl" variant="outline" className="flex-1" onClick={() => onOpenChange(false)}>
          {t("بیخیال")}
        </Button>
        <Button type="submit" size="xl" className="flex-1" loading={busy}>
          {t("ذخیره کن")}
        </Button>
      </div>
    </form>
  )

  if (desktop)
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogPopup className="max-h-[90dvh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-xl">{t("ویرایش نامه‌ام")}</DialogTitle>
          </DialogHeader>
          {form}
        </DialogPopup>
      </Dialog>
    )
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerPopup showBar className="mx-auto max-w-md">
        <DrawerHeader>
          <DrawerTitle className="text-xl">{t("ویرایش نامه‌ام")}</DrawerTitle>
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
