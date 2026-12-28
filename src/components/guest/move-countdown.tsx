import { useEffect, useState } from "react"

import { MOVE_WINDOW_MS } from "@/lib/config"
import { fa } from "@/components/sofreh"

export function useMoveWindow(startedAt: number | null) {
  const deadline = startedAt == null ? null : startedAt + MOVE_WINDOW_MS
  const [expiredDeadline, setExpiredDeadline] = useState<number | null>(null)

  // Only expiration changes board state. Second-by-second ticks belong to the label.
  useEffect(() => {
    if (deadline == null) return
    const timer = setTimeout(() => setExpiredDeadline(deadline), Math.max(0, deadline - Date.now()))
    return () => clearTimeout(timer)
  }, [deadline])

  return { deadline, expired: deadline != null && (deadline === expiredDeadline || deadline <= Date.now()) }
}

export function MoveCountdown({ deadline, en, moving = false }: { deadline: number | null; en: boolean; moving?: boolean }) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (deadline == null) return
    const timer = setInterval(() => {
      tick((value) => value + 1)
      if (deadline <= Date.now()) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [deadline])

  if (!moving && deadline == null) return en ? "Move it" : "جابه‌جاش کن"
  const seconds = deadline == null ? MOVE_WINDOW_MS / 1000 : Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
  return en ? seconds.toLocaleString("en-US") + " seconds" : fa(seconds) + " ثانیه"
}
