import { useEffect, useRef, useState } from "react"

import { toastManager } from "@/components/ui/toast"
import { MAX_AUDIO_RAW } from "@/lib/config"
import { validateAudioBlob } from "@/lib/filecheck"
import { useGuestLanguage } from "../guest-language"

const mimeTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]

type Recording = {
  recorder?: MediaRecorder
  stream?: MediaStream
  timer?: ReturnType<typeof setInterval>
}

function stopTracks(stream?: MediaStream) {
  stream?.getTracks().forEach((track) => track.stop())
}

function release(take: Recording) {
  clearInterval(take.timer)
  stopTracks(take.stream)
  take.stream = undefined
}

export function useVoiceRecorder(open: boolean, onTake?: () => void) {
  const { t } = useGuestLanguage()
  const current = useRef<Recording | null>(null)
  const [recState, setRecState] = useState<"idle" | "requesting" | "recording" | "done">("idle")
  const [recBlob, setRecBlob] = useState<Blob | null>(null)
  const [recSecs, setRecSecs] = useState(0)
  const [recBytes, setRecBytes] = useState(0)
  const [preview, setPreview] = useState<{ blob: Blob; url: string } | null>(null)

  useEffect(() => {
    if (!recBlob) {
      setPreview(null)
      return
    }
    const url = URL.createObjectURL(recBlob)
    setPreview({ blob: recBlob, url })
    return () => URL.revokeObjectURL(url)
  }, [recBlob])

  function abortTake() {
    const take = current.current
    if (!take) return
    current.current = null
    if (take.recorder) {
      take.recorder.ondataavailable = null
      take.recorder.onstop = null
      take.recorder.onerror = null
      if (take.recorder.state !== "inactive") take.recorder.stop()
    }
    release(take)
  }

  useEffect(() => abortTake, [])

  function stopRec() {
    const take = current.current
    if (!take) return
    if (!take.recorder) {
      // Ignore the eventual permission result and release its stream.
      current.current = null
      setRecState("idle")
    } else if (take.recorder.state !== "inactive") take.recorder.stop()
    release(take)
  }

  useEffect(() => {
    // Preserve a finished take when the compose drawer closes.
    if (!open) stopRec()
  }, [open])

  function discardRec() {
    abortTake()
    setRecBlob(null)
    setRecSecs(0)
    setRecBytes(0)
    setRecState("idle")
  }

  async function startRec() {
    if (!open || current.current) return
    const notify = (title: string) => toastManager.add({ title: t(title), type: "error" })
    const unsupported = "این مرورگر ضبط صدا رو پشتیبانی نمی‌کنه."
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      notify(unsupported)
      return
    }
    const mime = mimeTypes.find((type) => MediaRecorder.isTypeSupported(type))
    if (!mime) {
      notify(unsupported)
      return
    }

    const take: Recording = {}
    current.current = take
    setRecState("requesting")
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (error) {
      if (current.current !== take) return
      current.current = null
      setRecState("idle")
      const name = (error as Error).name
      if (name === "NotAllowedError") notify("دسترسی به میکروفون رد شده. تو تنظیمات مرورگر، برای این سایت میکروفون رو فعال کن.")
      else if (name === "NotFoundError") notify("میکروفونی پیدا نشد.")
      else notify("به میکروفون دسترسی ندادید.")
      return
    }
    if (current.current !== take) {
      stopTracks(stream)
      return
    }
    take.stream = stream
    const chunks: Blob[] = []
    let bytes = 0
    let seconds = 0
    const invalid = "صدای ضبط‌شده معتبر نیست. دوباره ضبط کن."
    try {
      const recorder = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 16000 })
      take.recorder = recorder
      recorder.ondataavailable = ({ data }) => {
        if (current.current !== take || !data.size) return
        bytes += data.size
        if (bytes > MAX_AUDIO_RAW) {
          discardRec()
          notify("صدا بیشتر از ۱ مگابایت شد.")
          return
        }
        chunks.push(data)
        setRecBytes(bytes)
      }
      recorder.onerror = () => {
        if (current.current !== take) return
        discardRec()
        notify(invalid)
      }
      recorder.onstop = async () => {
        release(take)
        if (current.current !== take) return
        const blob = new Blob(chunks, { type: mime })
        const valid = await validateAudioBlob(blob).catch(() => false)
        if (current.current !== take) return
        current.current = null
        if (!valid) {
          discardRec()
          notify(invalid)
          return
        }
        setRecBlob(blob)
        setRecState("done")
        onTake?.()
      }
      recorder.start(250)
      setRecSecs(0)
      setRecBytes(0)
      setRecState("recording")
      take.timer = setInterval(() => {
        setRecSecs(++seconds)
        if (seconds >= 480) stopRec()
      }, 1000)
    } catch {
      discardRec()
      notify(invalid)
    }
  }

  return {
    // Remain busy through the asynchronous final data and validation events.
    recordingPending: recState === "requesting" || recState === "recording",
    recState, recBlob, recSecs, recBytes, recMime: recBlob?.type ?? "",
    recUrl: preview?.blob === recBlob ? preview?.url : null,
    startRec, stopRec, discardRec,
  }
}
