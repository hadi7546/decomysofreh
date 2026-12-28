"use client"

import { useEffect, useState } from "react"

import { ItemArt } from "@/components/art/items"
import { ITEMS, type ItemKind } from "@/lib/catalog"
import { NOWRUZ_UNTIL, SIN_DATES, sinCount } from "@/lib/nowruz"

function Bowl({ children, color }: { children: React.ReactNode; color: string }) {
  return (
    <>
      <path d="M23 51h18l2 6H21Z" fill="#eaba69" />
      <path d="M6 32Q9 55 32 55T58 32Z" fill="#248781" />
      <path d="M11 41Q32 51 53 41M18 45l4 5 5-3 5 5 5-5 5 3 4-5" stroke="#ffe0a2" strokeWidth="1.8" fill="none" />
      <ellipse cx="32" cy="32" rx="26" ry="8" fill={color} stroke="#f6cf84" strokeWidth="3" />
      {children}
    </>
  )
}

// Order is chronological. Each new illustration keeps the previous gift's position.
const places: { kind: ItemKind; guest: string; x: number; y: number; sin: string; art: React.ReactNode }[] = [
  {
    kind: "watermelon", guest: "هادی", x: 30, y: 30, sin: "سیب",
    art: <>
      <path fill="#dc3941" d="M32 17C4 4 2 42 19 55Q24 59 32 56Q41 60 46 54C63 35 55 6 32 17Z" />
      <path fill="#a82037" stroke="none" d="M15 46Q48 56 50 21C60 32 48 60 33 54Q22 58 15 46" />
      <path d="M32 20Q33 12 27 6" fill="none" strokeWidth="4" />
      <path d="M32 15Q34 2 51 5Q47 17 32 15" fill="#92bb52" />
      <path d="M16 32Q16 25 22 23" stroke="#ffafa0" strokeWidth="4" fill="none" />
    </>,
  },
  {
    kind: "ajil", guest: "نگار", x: 72, y: 60, sin: "سنجد",
    art: <Bowl color="#733628">
      {[[16,28],[26,19],[38,20],[48,28],[26,31],[38,30]].map(([x,y],i) =>
        <g key={i} transform={`translate(${x} ${y}) rotate(${i % 2 ? 35 : -25})`}>
          <ellipse rx="6" ry="8" fill={i % 2 ? "#b7512f" : "#df8246"} strokeWidth="1.5" />
          <path d="M-2-4v3" stroke="#ffd394" />
        </g>)}
    </Bowl>,
  },
  {
    kind: "tea", guest: "سپهر", x: 45, y: 80, sin: "سرکه",
    art: <>
      <path fill="#bce0d9" d="M25 10h14v14c0 5 13 6 13 20q0 15-20 15T12 44c0-14 13-15 13-20Z" />
      <path fill="#be5426" stroke="none" d="M17 39q15-5 30 0Q53 56 32 56T17 39" />
      <ellipse fill="#f3a342" cx="32" cy="39" rx="15" ry="3" stroke="none" />
      <path d="M25 13 23 4h18l-2 9Z" fill="#cc9254" />
      <rect x="22" y="12" width="20" height="6" rx="3" fill="#e6faf2" />
      <path d="M22 46q-2-7 5-12" fill="none" stroke="white" strokeWidth="3" />
    </>,
  },
  {
    kind: "persimmon", guest: "مهرگان", x: 76, y: 83, sin: "سیر",
    art: <>
      <path d="M29 5h7q-1 16 11 21C68 41 49 61 32 55 9 61 0 36 19 26Q30 20 29 5Z" fill="#f6edd6" />
      <path d="M29 23Q12 43 27 55M36 22Q51 42 37 55M32 35v18" stroke="#c19390" fill="none" />
      <path d="m25 59 7-4 7 4M32 56v5" stroke="#e9b965" />
    </>,
  },
  {
    kind: "pomegranate", guest: "مبینا", x: 68, y: 24, sin: "سماق",
    art: <Bowl color="#892438">
      <path d="M9 32Q17 28 26 16Q32 9 38 16Q46 27 55 32" fill="#ad3240" strokeWidth="1.5" />
      <path d="M19 30h1m6-5h1m4-6h1m5 7h1m6 5h1m-15 1h1" stroke="#f1926e" strokeWidth="3" />
    </Bowl>,
  },
  {
    kind: "divan", guest: "سینا", x: 27, y: 62, sin: "سمنو",
    art: <Bowl color="#99532e">
      <path d="M16 32q12-8 29-1t-19 3" fill="none" stroke="#df9452" />
      <path d="M25 31q2-9 10-7-2 8-10 7m9 0q8-5 10 3-8 3-10-3" stroke="none" fill="#ffda94" />
    </Bowl>,
  },
  {
    kind: "candle", guest: "طاها", x: 50, y: 50, sin: "سبزه",
    art: <>
      <ellipse cx="32" cy="51" rx="29" ry="9" fill="#63b8ad" stroke="#ffdb8d" />
      {Array.from({ length: 13 }, (_, i) => (
        <path key={i} d={`M${14+i*3} 51q0 -22 ${i-6} ${-33-(i*7)%13}q10 16 6 33`}
          fill={["#66a23b","#a9d955","#438345"][i%3]} stroke="#335934" strokeWidth="1" />
      ))}
      <path d="M10 34q22 6 44 0v7q-22 6-44 0Z" fill="#e74440" />
      <path d="M32 39Q14 24 20 45L32 39Q50 24 44 45Z" fill="#ff6551" />
    </>,
  },
]

const SHOW_GRADUAL_HAFT_SIN = false

// Six gifts surround the sabzeh in the circular preview only.
const circlePositions = [[34, 25], [81, 52], [34, 79], [66, 79], [66, 25], [19, 52], [50, 52]]

export function SampleItems({ preview = false }: { preview?: boolean }) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!SHOW_GRADUAL_HAFT_SIN) return
    let timer: ReturnType<typeof setTimeout>
    const update = () => {
      clearTimeout(timer)
      const now = Date.now()
      setCount(sinCount(now))
      const next = SIN_DATES.find(date => date > now) ?? NOWRUZ_UNTIL
      if (next > now) timer = setTimeout(update, Math.min(next - now, 2147483647))
    }
    update()
    document.addEventListener("visibilitychange", update)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", update)
    }
  }, [])

  const visible = preview ? places.length : count
  return places.map(({ kind, guest, x, y, sin, art }, index) => (
    <div key={kind} role="img" aria-label={(index < visible ? sin : ITEMS[kind]) + "، از طرف " + guest}
      className="absolute w-[15%] -translate-1/2" style={{ left: (preview ? circlePositions[index][0] : x) + "%", top: (preview ? circlePositions[index][1] : y) + "%" }}>
      <span className="absolute bottom-full left-1/2 mb-0.5 -translate-x-1/2 rounded-full bg-background/90 px-1.5 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap shadow">
        {guest}
      </span>
      {index < visible ? (
        <svg viewBox="0 0 64 64" className="item-shadow block w-full" stroke="#301c17" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          {art}
        </svg>
      ) : <ItemArt kind={kind} className="item-shadow block w-full" />}
    </div>
  ))
}
