"use client"

import { useEffect, useEffectEvent } from "react"

// A slow response must finish or time out before another refresh starts.
export function useVisiblePoll(
  key: string | null,
  interval: number,
  refresh: (signal: AbortSignal) => Promise<void>,
  { immediate = true, onFocus = false } = {},
) {
  const run = useEffectEvent(refresh)
  useEffect(() => {
    if (key === null) return
    let active: AbortController | undefined
    const poll = async () => {
      if (document.hidden || active) return
      const controller = new AbortController()
      active = controller
      const timeout = window.setTimeout(() => controller.abort(), 15000)
      try {
        await run(controller.signal)
      } finally {
        window.clearTimeout(timeout)
        active = undefined
      }
    }
    if (immediate) void poll()
    const timer = window.setInterval(poll, interval * (0.8 + Math.random() * 0.4))
    document.addEventListener("visibilitychange", poll)
    if (onFocus) window.addEventListener("focus", poll)
    return () => {
      active?.abort()
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", poll)
      window.removeEventListener("focus", poll)
    }
  }, [key, interval, immediate, onFocus])
}
