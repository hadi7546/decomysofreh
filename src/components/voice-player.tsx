"use client"

import { DownloadIcon, PauseIcon, PlayIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { fa } from "@/components/sofreh"
import { cn } from "@/lib/utils"

const BARS = [10, 18, 13, 24, 16, 28, 20, 12, 26, 18, 30, 15, 22, 11, 25, 17, 29, 14, 21, 12, 27, 19, 13, 24, 16, 28, 18, 11, 23, 15, 26, 20, 12, 25, 17, 29, 14, 22, 10, 18]
const SPEEDS = [1, 1.5, 2]

function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "۰:۰۰"
  const total = Math.floor(seconds)
  return fa(Math.floor(total / 60)) + ":" + (total % 60 < 10 ? "۰" : "") + fa(total % 60)
}

// Custom voice player in the site's gold-on-dark language: play/pause,
// a waveform seek bar, elapsed/total time, speed and download. The
// slider itself runs left-to-right like every media player, even on
// the RTL page, so the fill always grows the way ears expect.
export function VoicePlayer({
  src,
  autoPlay = false,
  onDownload,
  downloadBusy = false,
  className,
}: {
  src: string
  autoPlay?: boolean
  onDownload?: () => void
  downloadBusy?: boolean
  className?: string
}) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [speed, setSpeed] = useState(1)

  useEffect(() => {
    setPlaying(false)
    setCurrent(0)
    setDuration(0)
    setSpeed(1)
  }, [src])

  const progress = duration > 0 ? Math.min(1, current / duration) : 0

  function toggle() {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) void audio.play().catch(() => {})
    else audio.pause()
  }

  function seek(value: number) {
    const audio = audioRef.current
    if (!audio || !duration) return
    audio.currentTime = value
    setCurrent(value)
  }

  function cycleSpeed() {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]
    setSpeed(next)
    if (audioRef.current) audioRef.current.playbackRate = next
  }

  return (
    <div dir="rtl" className={cn("w-full min-w-0 rounded-3xl border border-[#e7b45a]/25 bg-[#171008]/90 px-3.5 py-3 text-[#f6eddd] shadow-[0_18px_45px_-24px_rgba(0,0,0,0.9)]", className)}>
      <audio
        ref={audioRef}
        src={src}
        autoPlay={autoPlay}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setCurrent(0) }}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
      />
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? "مکث" : "پخش"}
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#c33b2e] text-white shadow-[0_10px_25px_-10px_rgba(195,59,46,0.9)] transition hover:bg-[#d4483a] active:scale-95"
        >
          {playing ? <PauseIcon className="size-5 fill-current" /> : <PlayIcon className="size-5 -scale-x-100 fill-current" />}
        </button>
        <div className="min-w-0 flex-1">
          <div dir="ltr" className="relative">
            <div aria-hidden className="flex h-9 min-w-0 items-center gap-[3px] overflow-hidden">
              {BARS.map((h, i) => (
                <span
                  key={i}
                  style={{ height: h }}
                  className={cn(
                    "w-[3px] min-w-0 flex-1 rounded-full transition-colors",
                    i / BARS.length <= progress ? "bg-[#e7b45a]" : "bg-white/25",
                    playing && i / BARS.length <= progress && "animate-pulse",
                  )}
                />
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={duration || 0}
              step={0.1}
              value={Math.min(current, duration || 0)}
              disabled={!duration}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label="جلو و عقب بردن صدا"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
            />
          </div>
          <div dir="ltr" className="mt-0.5 flex items-center justify-between text-xs font-bold text-[#cfbea6] tabular-nums">
            <span>{clock(current)}</span>
            <span>{clock(duration)}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={cycleSpeed}
          aria-label="سرعت پخش"
          className="shrink-0 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-extrabold text-[#e7b45a] transition hover:bg-white/10"
        >
          {fa(speed)}×
        </button>
        {onDownload && (
          <button
            type="button"
            onClick={onDownload}
            disabled={downloadBusy}
            aria-label="دانلود صدا"
            className="flex size-10 shrink-0 items-center justify-center rounded-full border border-[#e7b45a]/35 bg-[#e7b45a]/10 text-[#e7b45a] transition hover:bg-[#e7b45a]/20 active:scale-95 disabled:opacity-50"
          >
            <DownloadIcon className={cn("size-5", downloadBusy && "animate-bounce")} />
          </button>
        )}
      </div>
    </div>
  )
}
