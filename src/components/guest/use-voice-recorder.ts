import { useEffect, useRef, useState } from "react"

import { toastManager } from "@/components/ui/toast"
import { MAX_AUDIO_RAW, RECORDING_AUDIO_CONSTRAINTS, VOICE_AUDIO_BITS_PER_SECOND } from "@/lib/config"
import { validateAudioBlob } from "@/lib/filecheck"

const mimeTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]

const pcmRate = 16000
const pcmSeconds = 30

const mime = typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported
  ? undefined
  : mimeTypes.find((type) => MediaRecorder.isTypeSupported(type))

type Recording = {
  stopping?: boolean
  context?: AudioContext
  pcm?: AudioWorkletNode
  recorder?: MediaRecorder
  stream?: MediaStream
  timer?: ReturnType<typeof setInterval>
}

function stopTracks(stream?: MediaStream) {
  stream?.getTracks().forEach((track) => track.stop())
}

function release(take: Recording) {
  clearInterval(take.timer)
  if (take.pcm) {
    take.pcm.port.close()
    take.pcm.disconnect()
    take.pcm = undefined
  }
  void take.context?.close().catch(() => {})
  take.context = undefined
  stopTracks(take.stream)
  take.stream = undefined
}

export function useVoiceRecorder(t: (fa: string, en: string) => string, open: boolean, onTake?: () => void) {
  const current = useRef<Recording | null>(null)
  const [recState, setRecState] = useState<"idle" | "requesting" | "recording" | "finishing" | "done">("idle")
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
    if (!take || take.stopping) return
    take.stopping = true
    if (take.pcm) {
      setRecState("finishing")
      take.pcm.port.postMessage("stop")
      stopTracks(take.stream)
      clearInterval(take.timer)
      return
    }
    if (!take.recorder) {
      // Ignore the eventual permission result and release its stream.
      current.current = null
      setRecState("idle")
    } else {
      setRecState("finishing")
      if (take.recorder.state !== "inactive") take.recorder.stop()
    }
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
    const notify = (fa: string, en: string) => toastManager.add({ title: t(fa, en), type: "error" })
    if (!navigator.mediaDevices?.getUserMedia || (!mime && (typeof AudioContext === "undefined" || typeof AudioWorkletNode === "undefined"))) {
      notify("این مرورگر ضبط صدا رو پشتیبانی نمی‌کنه.", "This browser does not support voice recording.")
      return
    }

    const take: Recording = {}
    current.current = take
    setRecState("requesting")
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: RECORDING_AUDIO_CONSTRAINTS })
    } catch (error) {
      if (current.current !== take) return
      current.current = null
      setRecState("idle")
      const name = (error as Error)?.name
      if (name === "NotAllowedError") notify("دسترسی به میکروفون رد شده. تو تنظیمات مرورگر، برای این سایت میکروفون رو فعال کن.", "Microphone access was denied. Allow the microphone for this site in your browser settings.")
      else if (name === "NotFoundError") notify("میکروفونی پیدا نشد.", "No microphone was found.")
      else notify("به میکروفون دسترسی ندادید.", "Microphone access was not granted.")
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
    function fail() {
      if (current.current !== take) return
      discardRec()
      notify("صدای ضبط‌شده معتبر نیست. دوباره ضبط کن.", "That recording is not valid. Record it again.")
    }
    async function finish(blob: Blob) {
      release(take)
      if (current.current !== take) return
      take.stopping = true
      setRecState("finishing")
      setRecBytes(blob.size)
      const valid = blob.size > 0 && blob.size <= MAX_AUDIO_RAW && (await validateAudioBlob(blob).catch(() => false))
      if (current.current !== take) return
      if (!valid) return fail()
      current.current = null
      setRecBlob(blob)
      setRecState("done")
      onTake?.()
    }
    try {
      if (mime) {
        const recorder = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: VOICE_AUDIO_BITS_PER_SECOND })
        take.recorder = recorder
        recorder.ondataavailable = ({ data }) => {
          if (current.current !== take || !data.size) return
          bytes += data.size
          if (bytes > MAX_AUDIO_RAW) {
            discardRec()
            notify("صدا بیشتر از ۵ مگابایت شد.", "The voice note went over 5 MB.")
            return
          }
          chunks.push(data)
          setRecBytes(bytes)
        }
        recorder.onerror = fail
        recorder.onstop = () => void finish(new Blob(chunks, { type: recorder.mimeType || mime }))
        recorder.start(250)
      } else {
        const context = new AudioContext({ sampleRate: pcmRate })
        take.context = context
        await context.audioWorklet.addModule("/voice-pcm.js")
        if (current.current !== take) return
        await context.resume()
        if (current.current !== take) return
        const pcm = new AudioWorkletNode(context, "voice-pcm", {
          numberOfOutputs: 0,
          channelCount: 1,
          channelCountMode: "explicit",
          processorOptions: { maxBytes: Math.min(MAX_AUDIO_RAW, 44 + context.sampleRate * pcmSeconds * 2) },
        })
        take.pcm = pcm
        pcm.onprocessorerror = fail
        pcm.port.onmessage = ({ data }) => {
          if (current.current !== take) return
          if (typeof data === "number") setRecBytes(data)
          else if (data.byteLength <= 44) fail()
          else void finish(new Blob([data], { type: "audio/wav" }))
        }
        context.createMediaStreamSource(stream).connect(pcm)
      }
      setRecSecs(0)
      setRecBytes(0)
      setRecState("recording")
      take.timer = setInterval(() => {
        setRecSecs(++seconds)
        if (seconds >= (mime ? 480 : pcmSeconds)) stopRec()
      }, 1000)
    } catch {
      fail()
    }
  }

  return {
    pcmFallback: !mime,
    // Remain busy through the asynchronous final data and validation events.
    recordingPending: recState === "requesting" || recState === "recording" || recState === "finishing",
    recState, recBlob, recSecs, recBytes, recMime: recBlob?.type ?? "",
    recUrl: preview?.blob === recBlob ? preview?.url : null,
    startRec, stopRec, discardRec,
  }
}
