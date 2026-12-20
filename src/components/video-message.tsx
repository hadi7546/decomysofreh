import { useEffect, useRef, useState } from "react"
import { VideoIcon, UploadIcon } from "lucide-react"
import { MAX_VIDEO_RAW } from "@/lib/config"
import { validateVideoBlob } from "@/lib/filecheck"
import { sealVideo } from "@/lib/e2e"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { toastManager } from "@/components/ui/toast"

const seconds = 30

// Some WebM files have no finite duration, and codecs vary by browser.
function duration(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const el = document.createElement("video")
    const url = URL.createObjectURL(blob)
    function finish(value: number) {
      clearTimeout(timer)
      el.onloadedmetadata = el.onerror = null
      el.removeAttribute("src")
      URL.revokeObjectURL(url)
      resolve(value)
    }
    const timer = setTimeout(() => finish(NaN), 5000)
    el.preload = "metadata"
    el.onloadedmetadata = () => finish(el.videoWidth ? el.duration : -1)
    el.onerror = () => finish(NaN)
    el.src = url
  })
}

export function useVideoMessage(t: (fa: string, en: string) => string, open: boolean, pubKey: string | null, allowed: boolean | undefined, disabled: boolean, existing?: boolean) {
  const [blob, setBlob] = useState<Blob | null>(null)
  const [url, setUrl] = useState("")
  const [remove, setRemove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const generation = useRef(0)
  const editing = existing !== undefined

  useEffect(() => {
    if (!blob) return
    const src = URL.createObjectURL(blob)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [blob])

  useEffect(() => {
    setBusy(false)
    setStream(null)
    if (editing) {
      setBlob(null)
      setRemove(false)
    }
    return () => {
      generation.current++
      const rec = recorder.current
      if (rec && rec.state !== "inactive") rec.stop()
      rec?.stream.getTracks().forEach(track => track.stop())
      recorder.current = null
    }
  }, [open, editing])

  const tooLarge = t("ویدیو بیشتر از ۳ مگابایت شد.", "The video went over 3 MB.")
  const invalid = t("ویدیو معتبر نیست. دوباره امتحان کن.", "Invalid video. Try again.")
  function error(title: string) {
    toastManager.add({ title, type: "error" })
    setBusy(false)
  }

  async function accept(take: Blob, token: number, upload: boolean) {
    setBusy(true)
    try {
      if (take.size > MAX_VIDEO_RAW) return error(tooLarge)
      const valid = await validateVideoBlob(take)
      const length = valid && upload ? await duration(take) : 0
      if (generation.current !== token) return
      if (!valid || length < 0) return error(invalid)
      if (Number.isFinite(length) && length > seconds) return error(t("ویدیو باید حداکثر ۳۰ ثانیه باشه.", "Videos must be 30 seconds or shorter."))
      setRemove(false)
      setBlob(take)
      setBusy(false)
    } catch {
      if (generation.current === token) error(invalid)
    }
  }

  async function record() {
    const token = generation.current
    setBusy(true)
    let camera: MediaStream | undefined
    try {
      const mimeType = ["video/webm;codecs=vp8,opus", "video/mp4", "video/webm"].find(m => MediaRecorder.isTypeSupported(m))
      if (!mimeType) throw new Error()
      camera = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" }, audio: true })
      if (generation.current !== token) {
        camera.getTracks().forEach(track => track.stop())
        return
      }
      const rec = new MediaRecorder(camera, { mimeType, videoBitsPerSecond: 600000, audioBitsPerSecond: 32000 })
      const chunks: Blob[] = []
      let bytes = 0
      let failed = false
      function stop() {
        if (rec.state !== "inactive") rec.stop()
      }
      rec.ondataavailable = ({ data }) => {
        bytes += data.size
        if (bytes > MAX_VIDEO_RAW) stop()
        else chunks.push(data)
      }
      rec.onerror = () => {
        failed = true
        stop()
      }
      rec.onstop = () => {
        clearTimeout(limit)
        clearInterval(clock)
        rec.stream.getTracks().forEach(track => track.stop())
        if (generation.current !== token) return
        recorder.current = null
        setStream(null)
        if (failed || bytes > MAX_VIDEO_RAW) return error(failed ? invalid : tooLarge)
        void accept(new Blob(chunks, { type: rec.mimeType || mimeType }), token, false)
      }
      rec.start(500)
      const limit = setTimeout(stop, seconds * 1000)
      const clock = setInterval(() => setElapsed(n => Math.min(seconds, n + 1)), 1000)
      recorder.current = rec
      setElapsed(0)
      setStream(camera)
    } catch (e) {
      camera?.getTracks().forEach(track => track.stop())
      if (generation.current !== token) return
      const name = e instanceof DOMException ? e.name : ""
      error(name === "NotAllowedError" || name === "SecurityError"
        ? t("دسترسی دوربین و میکروفون داده نشد. از تنظیمات مرورگر اجازه بده یا فایل انتخاب کن.", "Camera and microphone access was denied. Allow it in browser settings or choose a file.")
        : name === "NotFoundError" || name === "OverconstrainedError"
          ? t("دوربین یا میکروفونی پیدا نشد. فایل انتخاب کن.", "No camera or microphone found. Choose a file.")
          : t("ضبط نشد. دوباره امتحان کن یا فایل انتخاب کن.", "Could not record. Try again or choose a file."))
    }
  }

  async function append(form: FormData) {
    if (!blob || !pubKey) return
    const { ct, epk, iv } = await sealVideo(pubKey, new Uint8Array(await blob.arrayBuffer()))
    form.append("video", new Blob([ct], { type: "application/octet-stream" }), "video.bin")
    form.append("videoEnc", JSON.stringify({ epk, iv, mime: blob.type }))
  }

  const box = !pubKey || (!allowed && !existing) ? null : (
    <div className="space-y-2">
      <Label>{editing ? t("ویدیومسیج", "Video message") : t("یه ویدیومسیج هم بذار (اختیاری)", "Add a video message too (optional)")}</Label>
      {stream ? (
        <>
          <video muted playsInline autoPlay ref={el => { if (el) el.srcObject = stream }} className="mx-auto aspect-square w-56 max-w-full rounded-full object-cover" />
          <Button type="button" className="w-full" onClick={() => {
            const rec = recorder.current
            if (rec?.state === "recording") rec.stop()
          }}>{t("توقف", "Stop")} · {elapsed.toLocaleString(t("fa", "en"))} / {t("۳۰ ثانیه", "30 seconds")}</Button>
        </>
      ) : (
        <>
          {blob && url && <video controls playsInline src={url} className="mx-auto aspect-square w-56 max-w-full rounded-full object-cover" />}
          <p className="text-xs text-muted-foreground">
            {remove ? t("ویدیومسیجت حذف می‌شه.", "Your video will be deleted.") : existing ? (blob ? t("جای ویدیوی قبلی رو می‌گیره.", "Replaces your previous video.") : t("یه ویدیومسیج گذاشتی.", "You added a video message.")) : t("حداکثر ۳۰ ثانیه و ۳ مگابایت", "Up to 30 seconds and 3 MB")}
          </p>
          <div className="flex flex-wrap gap-2">
            {allowed && <>
              <Button type="button" variant="outline" className="flex-1" disabled={disabled || busy} onClick={record}><VideoIcon />{blob || existing ? t("ضبط دوباره", "Record again") : t("ضبط ویدیو", "Record video")}</Button>
              <Button type="button" variant="outline" className="flex-1" disabled={disabled || busy} onClick={() => input.current?.click()}><UploadIcon />{t("انتخاب فایل", "Choose file")}</Button>
              <input hidden type="file" accept="video/*" ref={input} onChange={e => {
                const file = e.target.files?.[0]
                e.target.value = ""
                if (file) void accept(file, generation.current, true)
              }} />
            </>}
            {(blob || existing) && <Button type="button" variant="ghost" disabled={disabled || busy} onClick={() => blob ? setBlob(null) : setRemove(!remove)}>
              {remove ? t("لغو حذف", "Undo") : blob && existing ? t("حذف ویدیوی تازه", "Discard replacement") : t("حذف ویدیو", "Delete video")}
            </Button>}
          </div>
        </>
      )}
    </div>
  )
  return { box, busy, blob, append, action: blob ? "replace" : remove ? "delete" : "keep" }
}
