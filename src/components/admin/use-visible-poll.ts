import { useEffect, useEffectEvent } from "react"

// Schedule the next poll only after the previous one settles. A hidden tab
// or a page parked in Activity should have no outstanding polling work.
export function useVisiblePoll(run: (signal: AbortSignal) => Promise<void>, delay: number, immediate = false, resource = "") {
  const poll = useEffectEvent(run)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    let controller: AbortController | undefined
    async function tick() {
      const current = new AbortController()
      controller = current
      try {
        await poll(current.signal)
      } finally {
        if (!current.signal.aborted) timer = setTimeout(tick, delay)
      }
    }
    function stop() {
      clearTimeout(timer)
      controller?.abort()
    }
    function onVisibility() {
      stop()
      if (!document.hidden) void tick()
    }
    if (!document.hidden) {
      if (immediate) void tick()
      else timer = setTimeout(tick, delay)
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      stop()
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [delay, immediate, resource])
}
