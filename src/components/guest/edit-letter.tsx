import { useVideoMessage } from "../video-message"
import { useBeginBoardMutation } from "./use-board-sync"
import { useVoiceRecorder } from "./use-voice-recorder"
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
import { MAX_PIC } from "@/lib/config"
import { seal, sealBytes, sealFile } from "@/lib/e2e"
import { useLang } from "./language"
import { readSavedLetter, writeSavedLetter } from "./storage"

// «ویرایش نامه‌ام»: the guest rewrites or appends to their own letter
// (and name), and deletes/replaces its voice note and picture, until
// unlock. Everything new is sealed in this browser to the owner
// public key, exactly like placement. Prefill comes from the copy
// kept on this device at placement; without it the guest appends a
// new chunk instead of replacing a letter they cannot read back.
export function EditLetter({ open, onOpenChange, mineId, sofreh, initialGuest, desktop, allowFile, allowVideo, allowAudio, hasVideo, hasAudio, hasFile, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; mineId: string; sofreh: Sofreh; initialGuest: string; desktop: boolean; allowFile?: boolean; allowVideo?: boolean; allowAudio?: boolean; hasVideo: boolean; hasAudio: boolean; hasFile: boolean; onSaved: (guest: string, hasVideo: boolean, hasAudio: boolean, hasFile: boolean) => void }) {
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
  const { pcmFallback, recordingPending, recState, recBlob, recMime, recSecs, recBytes, recUrl, startRec, stopRec, discardRec } = useVoiceRecorder(t, open && !!allowAudio && !!sofreh.pubKey, () => setAudioDelete(false))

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

  const video = useVideoMessage(t, open, sofreh.pubKey, allowVideo, busy || recordingPending, hasVideo)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (busy || video.busy || recordingPending) return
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
              <Button type="button" variant="outline" size="xl" className="flex-1" disabled={!!busy || video.busy || recordingPending} onClick={startRec}>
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
        <Button type="button" variant="outline" size="xl" className="w-full" disabled={!!busy || video.busy || recordingPending} onClick={startRec}>
          <MicIcon />
          {t("ضبط صدا", "Record a voice message")}
        </Button>
      ) : null}
      {pcmFallback && allowAudio && recState === "idle" && !audioDelete && (
        <p className="text-xs text-muted-foreground">{t("در این مرورگر حداکثر ۳۰ ثانیه.", "Up to 30 seconds in this browser.")}</p>
      )}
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
        <Button type="button" size="xl" variant="outline" className="flex-1" disabled={busy} onClick={() => onOpenChange(false)}>
          {t("بیخیال", "Never mind")}
        </Button>
        <Button type="submit" size="xl" className="flex-1" disabled={!!busy || video.busy || recordingPending} loading={busy}>
          {t("ذخیره کن", "Save")}
        </Button>
      </div>
    </form>
  )

  if (desktop)
    return (
      <Dialog open={open} onOpenChange={busy ? undefined : onOpenChange}>
        <DialogPopup className="max-h-[90dvh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-xl">{t("ویرایش نامه‌ام", "Edit my letter")}</DialogTitle>
          </DialogHeader>
          {form}
        </DialogPopup>
      </Dialog>
    )
  return (
    <Drawer open={open} onOpenChange={busy ? undefined : onOpenChange}>
      <DrawerPopup showBar className="mx-auto max-w-md">
        <DrawerHeader>
          <DrawerTitle className="text-xl">{t("ویرایش نامه‌ام", "Edit my letter")}</DrawerTitle>
        </DrawerHeader>
        <div className="max-h-[78dvh] overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{form}</div>
      </DrawerPopup>
    </Drawer>
  )
}
