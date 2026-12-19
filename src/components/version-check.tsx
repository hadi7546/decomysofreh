"use client"

import { useEffect } from "react"

// A page left open (or restored from the back/forward cache) keeps
// running the bundle it loaded with, however many deploys happen
// meanwhile; that is how a visitor can still see a creation form
// without the username field long after it shipped. The build bakes
// its commit sha in (NEXT_PUBLIC_COMMIT_SHA) and /frontend-version reports
// the sha of the deployed frontend; when they differ, reload once so the
// visitor lands on the current version. Guards: never while typing
// or with anything typed into a form (a letter or the creation form
// must not be lost), never in a hidden tab, and at most once per
// five minutes per tab, so a frontend/backend deploy skew cannot
// turn into a reload loop.
const BAKED_SHA = process.env.NEXT_PUBLIC_COMMIT_SHA ?? ""
const RELOAD_KEY = "version-check-reloaded-at"
const RELOAD_GAP_MS = 5 * 60 * 1000

function formInUse() {
  const active = document.activeElement
  if (active instanceof HTMLElement && active.isContentEditable) return true
  for (const el of document.querySelectorAll("input, textarea, select")) {
    if (el === active) return true
    const input = el as HTMLInputElement
    if (input.type === "hidden" || input.type === "checkbox" || input.type === "radio") continue
    if (input.value) return true
  }
  return false
}

export function VersionCheck() {
  useEffect(() => {
    if (!/^[0-9a-f]{7,40}$/.test(BAKED_SHA)) return
    let stopped = false

    const check = async () => {
      if (stopped || document.visibilityState !== "visible") return
      try {
        const res = await fetch("/frontend-version", { cache: "no-store" })
        if (!res.ok) return
        const data = (await res.json()) as { commitSha?: string | null }
        if (!data.commitSha || data.commitSha === BAKED_SHA) return
        if (formInUse()) return
        const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0)
        if (Date.now() - last < RELOAD_GAP_MS) return
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
        window.location.reload()
      } catch {
        // Offline or a deploy mid-flight; the next check retries.
      }
    }

    const onVisible = () => {
      if (document.visibilityState === "visible") void check()
    }
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void check()
    }
    const first = window.setTimeout(() => void check(), 5000)
    const timer = window.setInterval(() => void check(), 300000 * (0.8 + Math.random() * 0.4))
    document.addEventListener("visibilitychange", onVisible)
    window.addEventListener("pageshow", onPageShow)
    return () => {
      stopped = true
      window.clearTimeout(first)
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
      window.removeEventListener("pageshow", onPageShow)
    }
  }, [])
  return null
}
