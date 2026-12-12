"use client"

import { useEffect } from "react"

// Yektanet native ad, home page only (placement 124779, «صفحه اصلی»).
// Never mount this on sofreh guest/owner/admin pages: the ad script is
// third-party code and those pages hold decrypted letters in the DOM.
// The loader below mirrors the panel snippet exactly (queue stub,
// preload link, async script, hourly version query), just run from a
// client component instead of an inline script so the nonce CSP holds.
export function YektanetAd({ className }: { className?: string }) {
  useEffect(() => {
    const w = window as unknown as Record<string, unknown>
    if (w.yektanetAnalyticsObject) return
    w.yektanetAnalyticsObject = "yektanet"
    const queue: unknown[][] = []
    w.yektanet = (...args: unknown[]) => queue.push(args)
    ;(w.yektanet as { q?: unknown[][] }).q = queue
    const r = new Date()
    const src =
      "https://cdn.yektanet.ir/superscript-v2/JDljdbYB/native-49754/yn_pub.js?v=" +
      r.getFullYear().toString() + "0" + r.getMonth() + "0" + r.getDate() + "0" + r.getHours()
    const preload = document.createElement("link")
    preload.rel = "preload"
    preload.as = "script"
    preload.href = src
    document.head.appendChild(preload)
    const script = document.createElement("script")
    script.async = true
    script.src = src
    document.head.appendChild(script)
  }, [])
  return (
    <div className={className}>
      {/* Containment: the placement currently renders a tall stack of
          native cards; clip it to roughly one small ad until the panel
          settings are tuned. */}
      <div className="mx-auto max-h-[260px] w-full max-w-[320px] overflow-hidden rounded-xl">
        <div id="pos-article-display-124779" className="min-h-24" />
      </div>
    </div>
  )
}
