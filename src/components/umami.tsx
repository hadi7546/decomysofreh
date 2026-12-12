"use client"

import { usePathname } from "next/navigation"
import { useEffect } from "react"

// Umami analytics, served first-party through /stats rewrites (next.config).
// Only public pages are tracked; the admin panel never loads the tracker,
// and neither does /s/[id]/owner, where decrypted letters sit in the DOM.
const PUBLIC = [/^\/$/, /^\/about$/, /^\/find$/, /^\/s\/[^/]+\/?$/]

export function Umami({ websiteId }: { websiteId: string }) {
  const pathname = usePathname()
  useEffect(() => {
    if (!PUBLIC.some((re) => re.test(pathname))) return
    if (document.querySelector("script[data-website-id]")) return
    const script = document.createElement("script")
    script.defer = true
    script.src = "/stats/script.js"
    script.dataset.websiteId = websiteId
    script.dataset.hostUrl = "/stats"
    script.dataset.domains = "decomysofreh.ir"
    script.dataset.doNotTrack = "true"
    document.body.appendChild(script)
  }, [pathname, websiteId])
  return null
}
