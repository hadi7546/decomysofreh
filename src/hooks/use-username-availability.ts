import { useEffect, useState } from "react"

type Result = "available" | "taken" | "invalid"

export function normalizeUsername(username: string) {
  return username.trim().toLowerCase().replace(/^@/, "")
}

export function useUsernameAvailability(username: string, enabled = true) {
  const candidate = enabled ? normalizeUsername(username) : ""
  const valid = /^[a-z0-9][a-z0-9_.-]{4,29}$/.test(candidate)
  const [result, setResult] = useState<{ candidate: string; state: Result }>()

  useEffect(() => {
    setResult(undefined)
    if (!valid) return

    return checkUsername(candidate, (state) => setResult({ candidate, state }))
  }, [candidate, valid])

  if (!candidate) return "idle"
  if (!valid) return "invalid"
  return result?.candidate === candidate ? result.state : "checking"
}


export function checkUsername(candidate: string, onResult: (state: Result) => void) {
  const controller = new AbortController()
  const timer = setTimeout(async () => {
    const res = await fetch("/api/username/check?username=" + encodeURIComponent(candidate), { signal: controller.signal }).catch(() => null)
    const data = await res?.json().catch(() => null)
    if (controller.signal.aborted) return
    onResult(data?.available ? "available" : data?.valid ? "taken" : "invalid")
  }, 350)
  return () => {
    clearTimeout(timer)
    controller.abort()
  }
}
