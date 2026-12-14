"use client"

import { useEffect, useState } from "react"

import { isNowruz, NOWRUZ_FROM, NOWRUZ_UNTIL } from "@/lib/nowruz"

// The seven haft-sin bowls along the bottom edge of the home board, only
// in Nowruz mode (after Yalda) and only where the caller opts in (home
// page; Hadi: «فقط صفحه اصلی»). Decorative and pointer-transparent.
const BOWLS: { name: string; fill: string; top: React.ReactNode }[] = [
  {
    name: "سبزه",
    fill: "#7fb069",
    top: <path d="M14 22c0-6-2-9-5-11M20 22c0-7 0-11 0-14M26 22c0-6 2-9 5-11" stroke="#95d17e" strokeWidth="2.4" fill="none" strokeLinecap="round" />,
  },
  {
    name: "سیب",
    fill: "#c8323c",
    top: (
      <>
        <circle cx="20" cy="17" r="7" fill="#d64550" />
        <path d="M20 11c1-3 3-4 6-4 0 3-2 5-6 4Z" fill="#7fb069" />
      </>
    ),
  },
  {
    name: "سیر",
    fill: "#e8e0cc",
    top: <path d="M20 8c4 4 6 7 6 11a6 6 0 1 1-12 0c0-4 2-7 6-11Z" fill="#f2ead8" />,
  },
  {
    name: "سنجد",
    fill: "#c9a86a",
    top: (
      <>
        <ellipse cx="16" cy="18" rx="4" ry="5.5" fill="#d9bc7f" />
        <ellipse cx="24" cy="18" rx="4" ry="5.5" fill="#c9a86a" />
      </>
    ),
  },
  {
    name: "سماق",
    fill: "#8e2f3c",
    top: <path d="M12 21c2-4 5-6 8-6s6 2 8 6Z" fill="#a63a4a" />,
  },
  {
    name: "سمنو",
    fill: "#8a5a33",
    top: <path d="M12 21c2-3 5-5 8-5s6 2 8 5Z" fill="#a06a3c" />,
  },
  {
    name: "سرکه",
    fill: "#b7c9a8",
    top: <path d="M18 9h4v4l2 3v7H16v-7l2-3Z" fill="#cfe0bd" />,
  },
]

export function HaftSinStrip() {
  const [on, setOn] = useState(false)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const apply = () => {
      const now = Date.now()
      setOn(isNowruz(now))
      const next = now < NOWRUZ_FROM ? NOWRUZ_FROM : now < NOWRUZ_UNTIL ? NOWRUZ_UNTIL : null
      if (next) timer = setTimeout(apply, Math.min(next - now + 50, 2_147_483_647))
    }
    apply()
    return () => clearTimeout(timer)
  }, [])
  if (!on) return null
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-[#0c1710]/92 via-[#0c1710]/70 to-transparent px-2 pt-5 pb-1.5">
      <div className="flex items-end justify-between">
        {BOWLS.map((b) => (
          <span key={b.name} className="flex w-[13%] flex-col items-center">
            <svg viewBox="0 0 40 34" className="w-full max-w-11">
              {b.top}
              <path d="M6 22h28c0 6-6 10-14 10S6 28 6 22Z" fill="#2e4a35" stroke="#a8d5a2" strokeOpacity="0.55" />
              <ellipse cx="20" cy="22" rx="14" ry="2.4" fill={b.fill} opacity="0.9" />
            </svg>
            <span className="mt-0.5 text-[10px] leading-3 font-medium text-[#d9ecd2]">{b.name}</span>
          </span>
        ))}
      </div>
    </div>
  )
}
