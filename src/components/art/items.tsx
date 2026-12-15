import { memo } from "react"

import { CDN_BASE, type ItemKind } from "@/lib/catalog"

import { serializeSvg } from "./serialize"

const INK = "#2a1611"
const s = { stroke: INK, strokeWidth: 1.8, strokeLinejoin: "round" as const, strokeLinecap: "round" as const }

const BOTEH = "M12 31 C4 31 2 24 3 19 C4 12 10 7 16 4 C19 2.5 21 3 20.5 5.5 C20 7.5 17.5 7 17 9 C21 12 22 17 21 22 C20 27.5 16.5 31 12 31 Z"

function Watermelon() {
  const seeds = [[22, 26, -30], [32, 30, 0], [42, 26, 30], [27, 35, -15], [37, 35, 15], [32, 39, 0]]
  return (
    <g transform="translate(0 -3)">
      <path d="M5 22 A27 27 0 0 0 59 22 Z" fill="#3f6b3a" {...s} />
      <path d="M9 22 A23 23 0 0 0 55 22 Z" fill="#d7e3b0" />
      <path d="M11.5 22 A20.5 20.5 0 0 0 52.5 22 Z" fill="#d8343f" />
      <path d="M14 23.5 H50" stroke="#ef6d73" strokeWidth="1.6" strokeLinecap="round" />
      {seeds.map(([x, y, r], i) => (
        <ellipse key={i} cx={x} cy={y} rx="1.4" ry="2.4" transform={"rotate(" + r + " " + x + " " + y + ")"} fill={INK} />
      ))}
    </g>
  )
}

function Pomegranate() {
  return (
    <g>
      <path d="M25 17 L26 9 L29.5 14 L32 8 L34.5 14 L38 9 L39 17 Z" fill="#8f1b25" {...s} />
      <circle cx="31" cy="35" r="19" fill="#b8232f" {...s} />
      <ellipse cx="23.5" cy="29" rx="4" ry="6.5" transform="rotate(25 23.5 29)" fill="#e2545c" opacity=".7" />
      <path d="M40 22 Q44 30 42 40" stroke="#8f1b25" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      {[[51, 47], [55, 52], [48, 53]].map(([x, y], i) => (
        <g key={i}>
          <ellipse cx={x} cy={y} rx="3" ry="3.6" fill="#d8343f" {...s} strokeWidth="1.2" />
          <circle cx={x - 0.9} cy={y - 1.2} r=".9" fill="#f7a3a6" />
        </g>
      ))}
    </g>
  )
}

function Persimmon() {
  return (
    <g>
      <ellipse cx="32" cy="36" rx="21" ry="18" fill="#e5782a" {...s} />
      <ellipse cx="23" cy="33" rx="4.5" ry="7" transform="rotate(30 23 33)" fill="#f4a65b" opacity=".8" />
      <path d="M32 17 Q36 22 43 22 Q38 25 38 30 Q34 26 32 26 Q30 26 26 30 Q26 25 21 22 Q28 22 32 17 Z" fill="#4f7a3f" {...s} />
      <path d="M32 23 L33 18" stroke="#6b3f25" strokeWidth="2.4" strokeLinecap="round" />
    </g>
  )
}

function Ajil() {
  const pist = [[24, 26, 20], [36, 22, -30], [40, 36, 60], [27, 39, -50]]
  const alm = [[31, 30, 40], [42, 28, -10], [22, 33, 80]]
  const rai = [[34, 38], [29, 22], [45, 33], [20, 28], [37, 44]]
  const haz = [[33, 25], [25, 44]]
  return (
    <g>
      <circle cx="32" cy="32" r="26" fill="#2e3f66" {...s} />
      {Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * Math.PI * 2
        return <circle key={i} cx={32 + Math.cos(a) * 23} cy={32 + Math.sin(a) * 23} r="1.1" fill="#efe2c6" />
      })}
      <circle cx="32" cy="32" r="20" fill="#e9dcc0" {...s} strokeWidth="1.4" />
      {pist.map(([x, y, r], i) => (
        <g key={i} transform={"rotate(" + r + " " + x + " " + y + ")"}>
          <ellipse cx={x} cy={y} rx="4.6" ry="3.2" fill="#c9b27a" {...s} strokeWidth="1.1" />
          <ellipse cx={x} cy={y} rx="2.6" ry="1" fill="#7a9a3c" />
        </g>
      ))}
      {alm.map(([x, y, r], i) => (
        <ellipse key={i} cx={x} cy={y} rx="5" ry="2.8" transform={"rotate(" + r + " " + x + " " + y + ")"} fill="#a0612f" {...s} strokeWidth="1.1" />
      ))}
      {haz.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="3.2" fill="#7a4a28" {...s} strokeWidth="1.1" />
      ))}
      {rai.map(([x, y], i) => (
        <ellipse key={i} cx={x} cy={y} rx="2" ry="1.5" fill="#5a2733" />
      ))}
    </g>
  )
}

function Basloogh() {
  const slice = (x: number, y: number, rx: number, ry: number, k: number) => (
    <g key={k}>
      <path d={"M" + (x - rx) + " " + y + " v3 a" + rx + " " + ry + " 0 0 0 " + rx * 2 + " 0 v-3 Z"} fill="#d9c49b" {...s} />
      <ellipse cx={x} cy={y} rx={rx} ry={ry} fill="#f7ecd2" {...s} />
      <ellipse cx={x} cy={y} rx={rx * 0.66} ry={ry * 0.66} fill="none" stroke="#cdb48a" strokeWidth="1.2" />
      <path d={"M" + (x - rx * 0.5) + " " + (y - ry * 0.15) + " q" + rx * 0.5 + " -" + ry * 0.6 + " " + rx + " " + ry * 0.15} fill="none" stroke="#b9a07a" strokeWidth="1.2" strokeLinecap="round" />
      <ellipse cx={x} cy={y} rx="2.1" ry="2.5" fill="#6f8f36" />
      {[[x - rx * 0.4, y - ry * 0.45], [x + rx * 0.4, y + ry * 0.4], [x + rx * 0.3, y - ry * 0.5]].map(([px, py], i) => (
        <circle key={i} cx={px} cy={py} r="0.9" fill="#8fa84e" />
      ))}
    </g>
  )
  return (
    <g>
      {slice(24, 38, 11, 7, 1)}
      {slice(41, 36, 10, 6.5, 2)}
      {slice(32, 23, 12, 8, 3)}
    </g>
  )
}

function Masghati() {
  const piece = (x: number, y: number) => (
    <g key={x + "-" + y}>
      <path d={"M" + x + " " + (y + 5) + " l7 -4 l7 4 v9 l-7 4 l-7 -4 Z"} fill="#d99a22" {...s} strokeWidth="1.4" />
      <path d={"M" + x + " " + (y + 5) + " l7 -4 l7 4 l-7 4 Z"} fill="#f6cf5e" {...s} strokeWidth="1.4" />
      <path d={"M" + (x + 7) + " " + (y + 9) + " v9"} stroke={INK} strokeWidth="1.2" />
      <ellipse cx={x + 7} cy={y + 4.5} rx="2.6" ry="1.2" fill="#6f8f36" />
    </g>
  )
  return (
    <g>
      <ellipse cx="32" cy="50" rx="27" ry="7" fill="#efe2c6" {...s} />
      {piece(11, 31)}
      {piece(25, 31)}
      {piece(39, 31)}
      {piece(18, 20)}
      {piece(32, 20)}
      {piece(25, 9)}
    </g>
  )
}

function Pumpkin() {
  return (
    <g>
      <path d="M30 14 C30 9 33 7 36 7" stroke="#5d6b2e" strokeWidth="3.2" fill="none" strokeLinecap="round" />
      <path d="M32 14 C14 12 5 24 6 37 C7 50 19 56 32 56 C45 56 57 50 58 37 C59 24 50 12 32 14 Z" fill="#d8641f" {...s} />
      <path d="M22 16 C13 24 13 44 22 54 M42 16 C51 24 51 44 42 54 M32 14 V56" stroke="#a8431a" strokeWidth="1.5" fill="none" />
      <ellipse cx="17" cy="26" rx="3" ry="6" transform="rotate(30 17 26)" fill="#f0a04e" opacity=".7" />
    </g>
  )
}

function Candle() {
  return (
    <g>
      <circle cx="32" cy="10" r="10" fill="#f2b84b" opacity=".14" />
      <circle cx="32" cy="10" r="6" fill="#f2b84b" opacity=".2" />
      <path d="M32 3 C35.4 7 36 9.6 34.6 12 C33.8 13.4 33 14 32 14 C31 14 30.2 13.4 29.4 12 C28 9.6 28.6 7 32 3 Z" fill="#f2a83b" />
      <path d="M32 7.5 C33.5 9.4 33.7 10.8 33.1 12 C32.8 12.6 32.4 12.9 32 12.9 C31.6 12.9 31.2 12.6 30.9 12 C30.3 10.8 30.5 9.4 32 7.5 Z" fill="#fff1c4" />
      <path d="M32 18 V14.2" stroke={INK} strokeWidth="1.2" strokeLinecap="round" />
      <path d="M25.5 18 H38.5 V33 H25.5 Z" fill="#f6ecd6" {...s} />
      <ellipse cx="32" cy="18" rx="6.5" ry="2" fill="#fbf5e6" {...s} strokeWidth="1.4" />
      <path d="M28 21 V30" stroke="#fffaf0" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M21 33 H43 C43 37 39 38.5 35.5 38.5 H28.5 C25 38.5 21 37 21 33 Z" fill="#d49a3a" {...s} />
      <path d="M28.5 38.5 H35.5 C35.5 41 33.5 41.5 33.5 44 C33.5 46.5 36 47 36 49.5 H28 C28 47 30.5 46.5 30.5 44 C30.5 41.5 28.5 41 28.5 38.5 Z" fill="#c9893a" {...s} />
      <path d="M22 49.5 H42 L46 54 H18 Z" fill="#d49a3a" {...s} />
      <ellipse cx="32" cy="55.5" rx="17" ry="4" fill="#c9893a" {...s} />
      <path d="M19 55 Q32 58.5 45 55" stroke="#f6d58a" strokeWidth="1" fill="none" />
    </g>
  )
}

function Tea() {
  return (
    <g>
      <path d="M14 55 H50 L47.5 60 H16.5 Z" fill="#a8782c" {...s} strokeWidth="1.4" />
      <path d="M20 50 H44 L46 55 H18 Z" fill="#c9893a" {...s} strokeWidth="1.4" />
      <path d="M18 50 C14 46 14 31 20 26 C23.5 23 28 22 32 22 C36 22 40.5 23 44 26 C50 31 50 46 46 50 Z" fill="#d49a3a" {...s} />
      <path d="M18.5 34 H45.5" stroke="#a8782c" strokeWidth="1.2" />
      <path d="M23 28 C20.5 33 20.5 42 22.5 47" stroke="#f6d58a" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <path d="M17 30 C9 29 8 41 16 41" stroke={INK} strokeWidth="1.8" fill="none" />
      <path d="M47 30 C55 29 56 41 48 41" stroke={INK} strokeWidth="1.8" fill="none" />
      <path d="M32 43 V47.5 H36" stroke={INK} strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="41.5" r="1.8" fill="#6e1f1c" {...s} strokeWidth="1" />
      <path d="M27 22 V17 H37 V22" fill="#c9893a" {...s} strokeWidth="1.4" />
      <path d="M23.5 17 C23.5 10.5 27 7 32 7 C37 7 40.5 10.5 40.5 17 Z" fill="#b8232f" {...s} strokeWidth="1.5" />
      <path d="M26.5 12.5 C27 10.5 28.5 9.3 30 9" stroke="#f0a0a0" strokeWidth="1.2" fill="none" strokeLinecap="round" />
      <circle cx="32" cy="5.5" r="1.6" fill="#d49a3a" {...s} strokeWidth="1" />
      <path d="M40.3 11.5 C45 11 46.5 14.5 44.5 16.5 L40.5 14.5" fill="#b8232f" {...s} strokeWidth="1.3" />
      <path d="M23.7 11 C20 10 19.5 15 23.5 16" stroke={INK} strokeWidth="1.3" fill="none" />
    </g>
  )
}

function TermehCloth() {
  const boteh = (x: number, y: number, k: number, sc = 0.5, rot = 0) => (
    <g key={k} transform={"translate(" + x + " " + y + ") rotate(" + rot + ") scale(" + sc + ")"}>
      <path d={BOTEH} fill="#d49a3a" />
    </g>
  )
  return (
    <g>
      <path d="M8 20 L50 14 L58 36 L16 43 Z" fill="#7a1d22" {...s} />
      <path d="M8 20 L16 43 L16 49 L8 26 Z" fill="#52141a" {...s} strokeWidth="1.4" />
      <path d="M16 43 L58 36 L58 42 L16 49 Z" fill="#5e171c" {...s} strokeWidth="1.4" />
      <path d="M13 22.5 L48 17.5 M14.5 38.5 L54 32.5" stroke="#d49a3a" strokeWidth="1" opacity=".85" />
      {boteh(17, 24, 1, 0.5, -8)}
      {boteh(33, 21.5, 2, 0.5, -8)}
      {boteh(25, 30, 3, 0.42, 172)}
      {boteh(42, 27.5, 4, 0.42, 172)}
    </g>
  )
}

function Divan() {
  return (
    <g transform="rotate(-8 32 32)">
      <rect x="13" y="13" width="40" height="40" rx="2" fill="#efe2c6" {...s} />
      <path d="M15 51 H51 M15 48.5 H51" stroke="#c9b48a" strokeWidth="1" />
      <rect x="10" y="10" width="40" height="40" rx="2.5" fill="#6e1f1c" {...s} />
      <rect x="44" y="10" width="6" height="40" fill="#521514" />
      <path d="M44 10 V50" stroke={INK} strokeWidth="1.4" />
      <rect x="14" y="14" width="26" height="32" rx="1" fill="none" stroke="#d49a3a" strokeWidth="1.2" />
      <path d="M27 21 L34 30 L27 39 L20 30 Z" fill="#d49a3a" />
      <path d="M27 25.5 L30.5 30 L27 34.5 L23.5 30 Z" fill="#6e1f1c" />
      {[[16, 16], [38, 16], [16, 44], [38, 44]].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="1.1" fill="#d49a3a" />
      ))}
    </g>
  )
}

function Shirini() {
  const flower = (cx: number, cy: number, k: number) => (
    <g key={k}>
      {Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * Math.PI * 2
        return <circle key={i} cx={cx + Math.cos(a) * 3.2} cy={cy + Math.sin(a) * 3.2} r="2.8" fill="#f6ecd6" stroke="#c9b48a" strokeWidth=".8" />
      })}
      <circle cx={cx} cy={cy} r="3.2" fill="#f6ecd6" />
      <circle cx={cx} cy={cy} r="1.2" fill="#c43a4a" />
    </g>
  )
  const clover = (cx: number, cy: number, k: number) => (
    <g key={k}>
      {[[0, -2.4], [2.4, 0], [0, 2.4], [-2.4, 0]].map(([dx, dy], i) => (
        <circle key={i} cx={cx + dx} cy={cy + dy} r="2.6" fill="#e2c58f" stroke="#b08a4e" strokeWidth=".8" />
      ))}
      <circle cx={cx} cy={cy} r="1" fill="#7a9a3c" />
    </g>
  )
  return (
    <g>
      <circle cx="32" cy="32" r="26" fill="#efe2c6" {...s} />
      <circle cx="32" cy="32" r="22" fill="none" stroke="#2e3f66" strokeWidth="1.3" />
      <circle cx="32" cy="32" r="20.5" fill="#f8f1e2" />
      {flower(25, 26, 1)}
      {flower(38, 27, 2)}
      {flower(31, 40, 3)}
      {clover(41, 39, 4)}
      {clover(21, 37, 5)}
      {clover(32, 20, 6)}
    </g>
  )
}

function Chocolate() {
  return (
    <g transform="rotate(-10 32 32)">
      <path d="M14 18 L50 18 L54 52 L10 52 Z" fill="#8f1b25" {...s} />
      <path d="M14 18 L50 18 L51 28 L13 28 Z" fill="#d49a3a" {...s} strokeWidth="1.4" />
      <rect x="17" y="7" width="30" height="24" rx="3" fill="#5a2d18" {...s} />
      {[0, 1, 2].map((i) => [0, 1].map((j) => (
        <rect key={i + "-" + j} x={19 + i * 9.3} y={9 + j * 10} width="7.6" height="8.2" rx="1.6" fill="#7a3f22" stroke="#3d1c0e" strokeWidth="1.1" />
      )))}
      <path d="M20 38 q4 -4 8 0 q4 4 8 0 q4 -4 8 0" stroke="#f6d58a" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <circle cx="32" cy="45" r="2.4" fill="#f6d58a" />
      <path d="M32 30 L27 37 L37 37 Z" fill="#f6d58a" />
      {[[18, 34], [46, 34], [24, 48], [40, 48]].map(([x, y], i) => (
        <path key={i} d={"M" + x + " " + (y - 2.2) + " L" + (x + 1) + " " + (y - 1) + " L" + (x + 2.2) + " " + y + " L" + (x + 1) + " " + (y + 1) + " L" + x + " " + (y + 2.2) + " L" + (x - 1) + " " + (y + 1) + " L" + (x - 2.2) + " " + y + " L" + (x - 1) + " " + (y - 1) + " Z"} fill="#ffe9a8" />
      ))}
    </g>
  )
}

// The paid slot kept its original kind id ("pinecone") so items and
// orders already stored under it keep rendering; the gift itself is now
// the golden pomegranate Hadi picked, without loose seeds.
function GoldenPomegranate() {
  return (
    <g>
      <path d="M25 17 L26 9 L29.5 14 L32 8 L34.5 14 L38 9 L39 17 Z" fill="#b97a1e" {...s} />
      <circle cx="31" cy="35" r="19" fill="#d49a3a" {...s} />
      <path d="M14 42 A19 19 0 0 0 48 42 A23 23 0 0 1 14 42 Z" fill="#b97a1e" opacity=".55" />
      <ellipse cx="23.5" cy="29" rx="4" ry="6.5" transform="rotate(25 23.5 29)" fill="#f2cf7e" opacity=".85" />
      <path d="M40 22 Q44 30 42 40" stroke="#96600f" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <path d="M20 47 Q31 53 43 46" stroke="#96600f" strokeWidth="1.4" fill="none" strokeLinecap="round" opacity=".7" />
      <path d="M50 14 l1.6 4 4 1.6 -4 1.6 -1.6 4 -1.6 -4 -4 -1.6 4 -1.6 Z" fill="#fff3c4" />
      <path d="M11 20 l1.2 3 3 1.2 -3 1.2 -1.2 3 -1.2 -3 -3 -1.2 3 -1.2 Z" fill="#fff3c4" />
    </g>
  )
}

function Flowerpot() {
  return (
    <g>
      <path d="M32 34 C32 26 30 20 26 15 M32 34 C33 25 36 19 41 14 M32 34 V16" stroke="#4f7a3f" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <path d="M29 27 C22 28 18 24 18 18 C24 18 28 21 29 27 Z" fill="#5d8a45" {...s} strokeWidth="1.3" />
      <path d="M35 25 C42 26 46 22 46 16 C40 16 36 19 35 25 Z" fill="#6f9a4e" {...s} strokeWidth="1.3" />
      {[[26, 12, "#d8343f"], [41, 11, "#e5782a"], [32, 7, "#c43a6b"]].map(([x, y, c], i) => (
        <g key={i}>
          {Array.from({ length: 6 }, (_, j) => {
            const a = (j / 6) * Math.PI * 2
            return <circle key={j} cx={Number(x) + Math.cos(a) * 4.4} cy={Number(y) + Math.sin(a) * 4.4} r="3.6" fill={String(c)} {...s} strokeWidth="1.1" />
          })}
          <circle cx={Number(x)} cy={Number(y)} r="2.6" fill="#f2b84b" {...s} strokeWidth="1.1" />
        </g>
      ))}
      <path d="M17 36 H47 L43 58 H21 Z" fill="#b85c38" {...s} />
      <rect x="14" y="32" width="36" height="7" rx="2" fill="#cf744a" {...s} />
      <path d="M19.5 41 H44.5" stroke="#f6d58a" strokeWidth="2" strokeLinecap="round" />
      <path d="M22 46 H42" stroke="#8f3f24" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M27 51 l3 3 l3 -3 l3 3 l3 -3" stroke="#f6d58a" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  )
}

const ART: Record<ItemKind, () => React.ReactNode> = {
  basloogh: Basloogh,
  masghati: Masghati,
  pumpkin: Pumpkin,
  termeh: TermehCloth,
  watermelon: Watermelon,
  pomegranate: Pomegranate,
  ajil: Ajil,
  persimmon: Persimmon,
  candle: Candle,
  tea: Tea,
  divan: Divan,
  shirini: Shirini,
  chocolate: Chocolate,
  pinecone: GoldenPomegranate,
  flowerpot: Flowerpot,
}

// Served as a cached image (src/app/api/item-art/[kind]/route.ts), like the
// carpets: inline SVG put ~2KB of markup per gift into every SSR page (a
// full board was ~79KB of SVG in a 116KB HTML) and made the server render
// thousands of nodes per request. The art below stays the source.
export const ItemArt = memo(function ItemArt({ kind, className }: { kind: ItemKind; className?: string }) {
  const k = ART[kind] ? kind : "pomegranate"
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={CDN_BASE + "/api/item-art/" + k} alt="" aria-hidden draggable={false} className={className} />
  )
})

// Standalone SVG markup of one gift at board size, for the item-art route.
export function itemArtSvg(kind: ItemKind): string | null {
  const Art = ART[kind]
  if (!Art) return null
  return serializeSvg(
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <Art />
    </svg>
  )
}

// Standalone SVG markup of one gift, for server-side rasterizing (the OG
// share image). The viewBox is padded by 4 units a side so the drop shadow
// the board applies via CSS (.item-shadow) has room to fall; the art itself
// still spans 64 of the ITEM_ART_BOX units, so callers scale the rendered
// image by ITEM_ART_BOX / 64 to keep the gift its board size. Unknown kinds
// return null so the caller can skip the item instead of erroring.
export const ITEM_ART_BOX = 72

export function itemSvg(kind: ItemKind, size: number): string | null {
  const Art = ART[kind]
  if (!Art) return null
  return serializeSvg(
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="-4 -4 72 72">
      <defs>
        <filter id="og-item-shadow" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="3" stdDeviation="1.6" floodColor="#140804" floodOpacity="0.55" />
        </filter>
      </defs>
      <g filter="url(#og-item-shadow)">
        <Art />
      </g>
    </svg>
  )
}
