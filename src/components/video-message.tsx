import { useEffect, useRef, useState } from "react"
import { VideoIcon, UploadIcon, PlayIcon, PauseIcon, Volume2Icon, VolumeXIcon } from "lucide-react"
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


function clock(n: number, fa: boolean) {
  const v = Math.max(0, Math.floor(Number.isFinite(n) ? n : 0))
  const text = Math.floor(v / 60) + ":" + String(v % 60).padStart(2, "0")
  return fa ? text.replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]) : text
}

// Circular Telegram-style player: tap to play/pause, gold progress ring
// around the circle (tap/drag on the ring to seek), time pill at bottom.
export function VideoPlayer({ src, fa = true, autoPlay = false, size = "w-64" }: { src: string; fa?: boolean; autoPlay?: boolean; size?: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [time, setTime] = useState(0)
  const [total, setTotal] = useState(0)
  const [ended, setEnded] = useState(false)
  const progress = total > 0 ? Math.min(1, time / total) : 0
  const R = 48, C = 2 * Math.PI * R

  function toggle() {
    const el = ref.current
    if (!el) return
    if (el.paused || el.ended) { if (el.ended) el.currentTime = 0; void el.play() } else el.pause()
  }
  function seek(e: React.PointerEvent<SVGSVGElement>) {
    const el = ref.current
    if (!el || !total) return
    const box = e.currentTarget.getBoundingClientRect()
    const angle = Math.atan2(e.clientY - box.top - box.height / 2, e.clientX - box.left - box.width / 2)
    const frac = ((angle + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2)
    el.currentTime = frac * total
    setTime(el.currentTime)
  }

  return (
    <div className={`relative mx-auto aspect-square ${size} max-w-full select-none`} dir="ltr">
      <video ref={ref} src={src} playsInline autoPlay={autoPlay} muted={muted}
        className="absolute inset-[3%] h-[94%] w-[94%] -scale-x-100 cursor-pointer rounded-full object-cover shadow-[0_18px_50px_rgba(0,0,0,.55)] ring-1 ring-white/15"
        onClick={toggle}
        onPlay={() => { setPlaying(true); setEnded(false) }}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setEnded(true) }}
        onTimeUpdate={e => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={e => setTotal(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onDurationChange={e => setTotal(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)} />
      <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={R} fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="2.4" />
        <circle cx="50" cy="50" r={R} fill="none" stroke="#e7b45a" strokeWidth="2.4" strokeLinecap="round"
          strokeDasharray={C} strokeDashoffset={C * (1 - progress)} className="transition-[stroke-dashoffset] duration-150" />
      </svg>
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full cursor-pointer" onPointerDown={seek} aria-hidden>
        <circle cx="50" cy="50" r={R} fill="none" stroke="transparent" strokeWidth="9" />
      </svg>
      {!playing && (
        <button type="button" onClick={toggle} aria-label={fa ? "پخش" : "Play"}
          className="absolute left-1/2 top-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm transition hover:scale-105 hover:bg-black/60">
          {ended ? <PlayIcon className="size-7 translate-x-0.5" /> : <PlayIcon className="size-7 translate-x-0.5" />}
        </button>
      )}
      {playing && (
        <button type="button" onClick={toggle} aria-label={fa ? "توقف" : "Pause"}
          className="absolute left-1/2 top-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full text-white opacity-0 transition hover:bg-black/35 hover:opacity-100 focus:opacity-100">
          <PauseIcon className="size-7" />
        </button>
      )}
      <div className="absolute bottom-[7%] left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-bold tabular-nums text-white backdrop-blur-sm">
        <span>{clock(time, fa)}</span><span className="opacity-50">/</span><span className="opacity-80">{clock(total, fa)}</span>
        <button type="button" aria-label={fa ? (muted ? "صدا روشن" : "بی‌صدا") : (muted ? "Unmute" : "Mute")}
          onClick={() => setMuted(m => !m)} className="ms-0.5 grid place-items-center rounded-full p-0.5 hover:bg-white/20">
          {muted ? <VolumeXIcon className="size-3.5" /> : <Volume2Icon className="size-3.5" />}
        </button>
      </div>
    </div>
  )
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
          <div className="relative mx-auto aspect-square w-56 max-w-full" dir="ltr">
            <video muted playsInline autoPlay ref={el => { if (el) el.srcObject = stream }} className="absolute inset-[3%] h-[94%] w-[94%] -scale-x-100 rounded-full object-cover ring-1 ring-white/15" />
            <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full -rotate-90">
              <circle cx="50" cy="50" r="48" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="2.4" />
              <circle cx="50" cy="50" r="48" fill="none" stroke="#e5484d" strokeWidth="2.4" strokeLinecap="round" strokeDasharray={2 * Math.PI * 48} strokeDashoffset={2 * Math.PI * 48 * (1 - elapsed / seconds)} className="transition-[stroke-dashoffset] duration-500" />
            </svg>
            <span className="absolute left-1/2 top-[8%] flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-bold text-white"><span className="size-2 animate-pulse rounded-full bg-red-500" />{clock(elapsed, t("fa", "en") === "fa")} / {clock(seconds, t("fa", "en") === "fa")}</span>
          </div>
          <Button type="button" className="w-full" onClick={() => {
            const rec = recorder.current
            if (rec?.state === "recording") rec.stop()
          }}>{t("توقف", "Stop")} · {elapsed.toLocaleString(t("fa", "en"))} / {t("۳۰ ثانیه", "30 seconds")}</Button>
        </>
      ) : (
        <>
          {blob && url && <VideoPlayer src={url} fa={t("fa", "en") === "fa"} size="w-56" />}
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
