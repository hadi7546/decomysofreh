import { useId } from "react"

import type { CarpetKey } from "@/lib/catalog"

import { serializeSvg } from "./serialize"

const C = {
  navy: "#1f2b4a",
  navy2: "#2e3f66",
  madder: "#7e221d",
  red: "#b8232f",
  wine: "#4e1016",
  rust: "#9a3f29",
  ivory: "#ebdcbc",
  gold: "#d49a3a",
  ochre: "#c9893a",
  green: "#4f7a3f",
  charcoal: "#17191c",
  lori: "#9c2229",
  abrash: "#7c3a28",
  ember: "#bf5a32",
  indigo: "#1b2342",
  burgundy: "#701c2e",
  golvani: "#0a0a0c",
}

type Ids = (name: string) => string
type P = Record<string, string>
type R = [x: number, y: number, w: number, h: number]

// distances from the carpet edge (the body runs y 8..392)
const L = { o1: 3, b0: 9, b1: 33, i1: 38 }

function stepped(cx: number, cy: number, w: number, h: number, n = 4) {
  const dx = w / n,
    dy = h / n
  const pts: string[] = []
  for (let i = 0; i < n; i++) pts.push(cx + i * dx + "," + (cy - h + i * dy), cx + (i + 1) * dx + "," + (cy - h + i * dy))
  for (let i = 0; i < n; i++) pts.push(cx + w - i * dx + "," + (cy + i * dy), cx + w - i * dx + "," + (cy + (i + 1) * dy))
  for (let i = 0; i < n; i++) pts.push(cx - i * dx + "," + (cy + h - i * dy), cx - (i + 1) * dx + "," + (cy + h - i * dy))
  for (let i = 0; i < n; i++) pts.push(cx - w + i * dx + "," + (cy - i * dy), cx - w + i * dx + "," + (cy - (i + 1) * dy))
  return pts.join(" ")
}

const BOTEH = "M12 31 C4 31 2 24 3 19 C4 12 10 7 16 4 C19 2.5 21 3 20.5 5.5 C20 7.5 17.5 7 17 9 C21 12 22 17 21 22 C20 27.5 16.5 31 12 31 Z"

// Rectangles covering the four strips between insets a and b from the carpet edge
function ring(a: number, b: number, key: string, props: P) {
  const t = b - a
  const rects: R[] = [
    [a, 8 + a, 300 - 2 * a, t],
    [a, 392 - b, 300 - 2 * a, t],
    [a, 8 + b, t, 384 - 2 * b],
    [300 - b, 8 + b, t, 384 - 2 * b],
  ]
  return rects.map(([x, y, w, h], i) => <rect key={key + i} x={x} y={y} width={w} height={h} {...props} />)
}

const lines = (a: number, color: string, width = 1.2) => (
  <rect x={a} y={8 + a} width={300 - 2 * a} height={384 - 2 * a} fill="none" stroke={color} strokeWidth={width} />
)

// Repeats a motif along the four main-border bands, spaced evenly between the corner blocks,
// then puts one turned motif in each corner block so the border turns cleanly
function Band({ id, period, motif, upright }: { id: Ids; period: number; motif: React.ReactNode; upright?: boolean }) {
  const mid = (L.b0 + L.b1) / 2
  const centers = (from: number, to: number, count: number) => Array.from({ length: count }, (_, i) => from + ((to - from) / count) * (i + 0.5))
  const hCount = Math.max(1, Math.floor((300 - L.b0 - L.b1 - 4) / period))
  const vCount = Math.max(1, Math.floor((384 - 2 * L.b1 - 4) / period))
  const horiz = (cy: number, k: string) =>
    centers(L.b0, 300 - L.b1, hCount).map((cx, i) => (
      <g key={k + i} transform={"translate(" + (cx - 12) + " " + (cy - 12) + ")"}>
        {motif}
      </g>
    ))
  const vert = (cx: number, dir: 1 | -1, k: string) =>
    centers(8 + L.b1, 392 - L.b1, vCount).map((cy, i) => (
      <g key={k + i} transform={upright ? "translate(" + (cx - 12) + " " + (cy - 12) + ")" : "translate(" + cx + " " + cy + ") rotate(" + 90 * dir + ") translate(-12 -12)"}>
        {motif}
      </g>
    ))
  const corner = (cx: number, cy: number, k: string) => (
    <g key={k} transform={"translate(" + cx + " " + cy + ") scale(.9) translate(-12 -12)"}>
      {motif}
    </g>
  )
  return (
    <>
      <defs>
        <clipPath id={id("clip")}>
          {[
            [L.b0, 8 + L.b0, 300 - L.b0 - L.b1, L.b1 - L.b0],
            [L.b0, 392 - L.b1, 300 - L.b0 - L.b1, L.b1 - L.b0],
            [L.b0, 8 + L.b1, L.b1 - L.b0, 384 - 2 * L.b1],
            [300 - L.b1, 8 + L.b1, L.b1 - L.b0, 384 - 2 * L.b1],
          ].map(([x, y, w, h], i) => (
            <rect key={i} x={x} y={y} width={w} height={h} />
          ))}
        </clipPath>
      </defs>
      <g clipPath={"url(#" + id("clip") + ")"} clipRule="nonzero">
        {horiz(8 + mid, "t")}
        {horiz(392 - mid, "b")}
        {vert(mid, 1, "l")}
        {vert(300 - mid, -1, "r")}
      </g>
      {corner(mid, 8 + mid, "ct1")}
      {corner(300 - mid, 8 + mid, "ct2")}
      {corner(mid, 392 - mid, "cb1")}
      {corner(300 - mid, 392 - mid, "cb2")}
    </>
  )
}

// Guard stripes: outer dark edge, a narrow guard with small dots, main band, inner guard
function Guards({ edge, outer, guard, dots, inner, line }: P) {
  const g = (L.o1 + L.b0) / 2
  const gi = (L.b1 + L.i1) / 2
  return (
    <>
      <rect x="0" y="0" width="300" height="400" fill={edge} />
      {ring(L.o1, L.b0, "og", { fill: outer })}
      {Array.from({ length: Math.floor((300 - 2 * g) / 8) + 1 }, (_, i) => g + i * 8)
        .filter((x, i, a) => x < a[a.length - 1] - 2 || a.length === 1)
        .map((x) => (
          <g key={"h" + x} fill={dots}>
            <circle cx={x} cy={8 + g} r="1.2" />
            <circle cx={x} cy={392 - g} r="1.2" />
          </g>
        ))}
      {Array.from({ length: Math.floor((384 - 2 * g) / 8) }, (_, i) => 8 + g + i * 8 + 4).map((y) => (
        <g key={"v" + y} fill={dots}>
          <circle cx={g} cy={y} r="1.2" />
          <circle cx={300 - g} cy={y} r="1.2" />
        </g>
      ))}
      {ring(L.b0, L.b1, "mb", { fill: guard })}
      {ring(L.b1, L.i1, "ig", { fill: inner })}
      {lines(L.b0, line)}
      {lines(L.b1, line)}
      {lines(L.i1, line)}
    </>
  )
}

const field = (color: string) => <rect x={L.i1} y={8 + L.i1} width={300 - 2 * L.i1} height={384 - 2 * L.i1} fill={color} />

function Toranj({ id }: { id: Ids }) {
  void id
  return (
    <>
      <Guards edge={C.navy} outer={C.wine} guard={C.navy} dots={C.ivory} inner={C.ivory} line={C.gold} />
      <Band id={id}
        period={24}
        motif={
          <g>
            <path d="M12 2 L21 12 L12 22 L3 12 Z" fill={C.ivory} />
            <path d="M12 6.5 L17 12 L12 17.5 L7 12 Z" fill={C.red} />
            <circle cx="12" cy="12" r="1.8" fill={C.gold} />
            <path d="M0 9 L3 12 L0 15 L-3 12 Z M24 9 L27 12 L24 15 L21 12 Z" fill={C.gold} opacity=".9" />
          </g>
        }
      />
      {field(C.madder)}
    </>
  )
}

function Kashan({ id }: { id: Ids }) {
  void id
  return (
    <>
      <Guards edge={C.navy} outer={C.ivory} guard={C.navy2} dots={C.navy} inner={C.red} line={C.ivory} />
      <Band id={id}
        period={28}
        motif={
          <g>
            <path d="M0 12 C6 4 22 4 28 12 C22 20 6 20 0 12 Z" fill="none" stroke={C.gold} strokeWidth="1" opacity=".8" />
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
              const a = (i / 8) * Math.PI * 2
              return <ellipse key={i} cx={14 + Math.cos(a) * 5.2} cy={12 + Math.sin(a) * 5.2} rx="3.2" ry="2.3" transform={"rotate(" + (i * 45) + " " + (14 + Math.cos(a) * 5.2) + " " + (12 + Math.sin(a) * 5.2) + ")"} fill={C.red} stroke={C.ivory} strokeWidth=".5" />
            })}
            <circle cx="14" cy="12" r="2.8" fill={C.ivory} />
            <circle cx="14" cy="12" r="1.2" fill={C.gold} />
          </g>
        }
      />
      {field("#74191f")}
    </>
  )
}

function Qashqai({ id }: { id: Ids }) {
  void id
  return (
    <>
      <Guards edge={C.navy} outer={C.rust} guard={C.ivory} dots={C.navy} inner={C.navy} line={C.ochre} />
      <Band id={id}
        period={20}
        motif={
          <g>
            <path d="M0 22 L10 4 L20 22 Z" fill={C.navy} />
            <path d="M5.5 22 L10 13 L14.5 22 Z" fill={C.rust} />
            <path d="M10 2 L12 5 L10 8 L8 5 Z" fill={C.rust} />
          </g>
        }
      />
      {field(C.rust)}
    </>
  )
}

function Termeh({ id }: { id: Ids }) {
  void id
  return (
    <>
      <rect x="0" y="4" width="300" height="392" rx="3" fill="#2a0c10" />
      <Guards edge="#2a0c10" outer={C.wine} guard={C.wine} dots={C.gold} inner="#3a0d12" line={C.gold} />
      <Band id={id}

        upright
        period={22}
        motif={
          <g transform="translate(5 1) scale(.66)">
            <path d={BOTEH} fill={C.gold} />
            <path d={BOTEH} transform="translate(7.5 14) scale(.4)" fill={C.wine} />
          </g>
        }
      />
      {field("#5a151b")}
    </>
  )
}

function Gelim({ id }: { id: Ids }) {
  void id
  return (
    <>
      <Guards edge={C.ivory} outer={C.navy} guard={C.ochre} dots={C.navy} inner={C.ivory} line={C.navy} />
      <Band id={id}

        period={22}
        motif={
          <g>
            <polygon points={stepped(11, 12, 9, 9, 3)} fill={C.navy} />
            <polygon points={stepped(11, 12, 4, 4, 2)} fill={C.ivory} />
            <path d="M0 12 L4 8 L4 16 Z M22 12 L18 8 L18 16 Z" fill={C.rust} />
          </g>
        }
      />
      {field("#7e2a22")}
    </>
  )
}

// After the woven Lori sofreh cloth Hadi sent: a wide near-black border with
// small red motifs, a sawtooth edge where the border meets the deep madder
// field, a muted brown abrash pool in the middle and a rust band near the bottom.
function Lori({ id }: { id: Ids }) {
  const top = 36
  const bottom = 364
  const teeth = 12
  const pitch = (bottom - top) / teeth
  const pts: string[] = ["44," + top, "256," + top]
  for (let i = 0; i < teeth; i++) pts.push("271," + (top + pitch * (i + 0.5)), "256," + (top + pitch * (i + 1)))
  pts.push("44," + bottom)
  for (let i = 0; i < teeth; i++) pts.push("29," + (bottom - pitch * (i + 0.5)), "44," + (bottom - pitch * (i + 1)))
  const fieldPts = pts.join(" ")
  const motif = (cx: number, cy: number, k: string) => (
    <g key={k}>
      <polygon points={stepped(cx, cy, 7.5, 7.5, 2)} fill="none" stroke="#b02a30" strokeWidth="1.7" />
      <path d={"M" + cx + " " + (cy - 3.6) + " L" + (cx + 3.6) + " " + cy + " L" + cx + " " + (cy + 3.6) + " L" + (cx - 3.6) + " " + cy + " Z"} fill="#b02a30" />
    </g>
  )
  return (
    <>
      <rect x="0" y="0" width="300" height="400" fill={C.charcoal} />
      <defs>
        <clipPath id={id("lori")}>
          <polygon points={fieldPts} />
        </clipPath>
      </defs>
      <polygon points={fieldPts} fill={C.lori} />
      <g clipPath={"url(#" + id("lori") + ")"}>
        <ellipse cx="150" cy="222" rx="96" ry="56" fill={C.abrash} opacity=".36" />
        <ellipse cx="146" cy="218" rx="78" ry="45" fill={C.abrash} opacity=".3" />
        <ellipse cx="152" cy="224" rx="58" ry="34" fill={C.abrash} opacity=".26" />
        <path d="M20 324 C90 313 205 332 280 319 L280 347 L20 347 Z" fill={C.ember} />
        <path d="M20 347 C100 341 200 352 280 345 L280 370 L20 370 Z" fill="#86391f" />
      </g>
      {[54, 102, 150, 198, 246].map((x, i) => motif(x, 22, "t" + i))}
      {[54, 102, 150, 198, 246].map((x, i) => motif(x, 378, "b" + i))}
      {[72, 124, 176, 228, 280, 332].map((y, i) => motif(20, y, "l" + i))}
      {[72, 124, 176, 228, 280, 332].map((y, i) => motif(280, y, "r" + i))}
    </>
  )
}

// Baluch rug, border only, after Hadi's reference photos: a deep-red main
// border with small cream stepped motifs, flanked by narrow zigzag, diamond
// and dotted guard stripes, around a plain deep-red field.
function Balochi({ id }: { id: Ids }) {
  void id
  const along = (from: number, to: number, count: number) =>
    Array.from({ length: count }, (_, i) => from + ((to - from) / (count - 1)) * i)
  const diamond = (cx: number, cy: number, r: number, fill: string, k: string) => (
    <path
      key={k}
      d={"M" + cx + " " + (cy - r) + " L" + (cx + r) + " " + cy + " L" + cx + " " + (cy + r) + " L" + (cx - r) + " " + cy + " Z"}
      fill={fill}
    />
  )
  const motif = (cx: number, cy: number, alt: boolean, k: string) => (
    <g key={k}>
      <path
        d={
          "M" + cx + " " + (cy - 8.2) + " V" + (cy - 5.8) +
          " M" + cx + " " + (cy + 5.8) + " V" + (cy + 8.2) +
          " M" + (cx - 8.2) + " " + cy + " H" + (cx - 5.8) +
          " M" + (cx + 5.8) + " " + cy + " H" + (cx + 8.2)
        }
        stroke={C.ivory}
        strokeWidth="1.1"
      />
      <polygon points={stepped(cx, cy, 6.1, 6.1, 3)} fill={alt ? "#d8b36a" : C.ivory} />
      <polygon points={stepped(cx, cy, 4.3, 4.3, 2)} fill="#21121b" />
      {diamond(cx, cy, 2.5, alt ? C.red : C.gold, k + "d")}
      <circle cx={cx} cy={cy} r=".8" fill={C.ivory} />
    </g>
  )
  const guardMarks = (
    inset: number,
    step: number,
    mark: (cx: number, cy: number, i: number, k: string) => React.ReactNode,
    key: string
  ) => {
    const hCount = Math.round((300 - 2 * inset) / step) + 1
    const vCount = Math.round((384 - 2 * inset) / step) + 1
    return (
      <>
        {along(inset, 300 - inset, hCount).map((x, i) => mark(x, 8 + inset, i, key + "t" + i))}
        {along(inset, 300 - inset, hCount).map((x, i) => mark(x, 392 - inset, i, key + "b" + i))}
        {along(8 + inset, 392 - inset, vCount)
          .slice(1, -1)
          .map((y, i) => mark(inset, y, i + 1, key + "l" + i))}
        {along(8 + inset, 392 - inset, vCount)
          .slice(1, -1)
          .map((y, i) => mark(300 - inset, y, i + 1, key + "r" + i))}
      </>
    )
  }
  const zigzag = (inset: number, color: string, k: string) => {
    const amp = 1.05
    const step = 6
    const h = along(inset, 300 - inset, Math.round((300 - 2 * inset) / step) + 1)
    const v = along(8 + inset, 392 - inset, Math.round((384 - 2 * inset) / step) + 1)
    const side = (pts: string[], key: string) => (
      <polyline key={key} points={pts.join(" ")} fill="none" stroke={color} strokeWidth="1" />
    )
    return (
      <g key={k}>
        {side(h.map((x, i) => x + "," + (8 + inset + (i % 2 ? amp : -amp))), k + "t")}
        {side(h.map((x, i) => x + "," + (392 - inset + (i % 2 ? -amp : amp))), k + "b")}
        {side(v.map((y, i) => inset + (i % 2 ? amp : -amp) + "," + y), k + "l")}
        {side(v.map((y, i) => 300 - inset + (i % 2 ? -amp : amp) + "," + y), k + "r")}
      </g>
    )
  }
  return (
    <>
      <rect x="0" y="0" width="300" height="400" fill="#16080b" />
      {ring(2, 5, "bo1", { fill: "#5d121c" })}
      {ring(5, 8, "bo2", { fill: "#17131f" })}
      {ring(8, 11, "bo3", { fill: "#e4d2aa" })}
      {ring(11, 29, "bmain", { fill: "#741622" })}
      {ring(29, 32, "bi1", { fill: "#e4d2aa" })}
      {ring(32, 35, "bi2", { fill: "#1b1420" })}
      {ring(35, 38, "bi3", { fill: "#7a1a22" })}
      {ring(38, 40, "bi4", { fill: "#21121b" })}
      {ring(40, 41, "bi5", { fill: C.ivory })}
      <rect x="41" y="49" width="218" height="302" fill="#64131f" />
      {lines(2, "#2b0d12", .8)}
      {lines(5, C.gold, .7)}
      {lines(8, "#2b0d12", .8)}
      {lines(11, C.ivory, .9)}
      {lines(29, C.ivory, .9)}
      {lines(32, "#2b0d12", .8)}
      {lines(35, C.gold, .7)}
      {lines(38, C.ivory, .7)}
      {guardMarks(6.5, 9, (x, y, i, k) => <circle key={k} cx={x} cy={y} r=".75" fill={i % 2 ? C.gold : C.ivory} />, "og")}
      {zigzag(9.5, "#741622", "oz")}
      {along(42, 258, 13).map((x, i) => motif(x, 28, i % 2 === 1, "mt" + i))}
      {along(42, 258, 13).map((x, i) => motif(x, 372, i % 2 === 1, "mb" + i))}
      {along(50, 350, 18).map((y, i) => motif(20, y, i % 2 === 1, "ml" + i))}
      {along(50, 350, 18).map((y, i) => motif(280, y, i % 2 === 1, "mr" + i))}
      {motif(20, 28, false, "mct1")}
      {motif(280, 28, false, "mct2")}
      {motif(20, 372, false, "mcb1")}
      {motif(280, 372, false, "mcb2")}
      {along(51, 249, 12).map((x, i) => diamond(x, 28, 1.5, i % 2 ? "#21121b" : C.gold, "dt" + i))}
      {along(51, 249, 12).map((x, i) => diamond(x, 372, 1.5, i % 2 ? "#21121b" : C.gold, "db" + i))}
      {along(58.8, 341.2, 17).map((y, i) => diamond(20, y, 1.5, i % 2 ? "#21121b" : C.gold, "dl" + i))}
      {along(58.8, 341.2, 17).map((y, i) => diamond(280, y, 1.5, i % 2 ? "#21121b" : C.gold, "dr" + i))}
      {guardMarks(30.5, 9, (x, y, i, k) => diamond(x, y, 1.35, i % 2 ? "#21121b" : C.red, k), "ig1")}
      {guardMarks(33.5, 9, (x, y, i, k) => <circle key={k} cx={x} cy={y} r=".75" fill={i % 2 ? C.gold : C.ivory} />, "ig2")}
      {guardMarks(36.5, 9, (x, y, i, k) => diamond(x, y, 1, i % 2 ? C.ivory : C.gold, k), "ig3")}
    </>
  )
}

// Goloni, border only, after the flower motif Hadi sent: large layered
// magenta blooms with white inner petal rings repeat around a near-black
// border, separated by white branch sprigs, with a thin ivory diamond frame
// inside it and a plain empty center for the gifts.
function Golvani({ id }: { id: Ids }) {
  void id
  const along = (from: number, to: number, count: number) =>
    Array.from({ length: count }, (_, i) => from + ((to - from) / (count - 1)) * i)
  const petals = (count: number, d: string, fill: string, stroke: string, width: number, offset = 0) =>
    Array.from({ length: count }, (_, i) => (
      <path
        key={i}
        d={d}
        transform={"rotate(" + (offset + (360 / count) * i) + ")"}
        fill={fill}
        stroke={stroke}
        strokeWidth={width}
        strokeLinejoin="round"
      />
    ))
  const flower = (cx: number, cy: number, k: string) => (
    <g key={k} transform={"translate(" + cx + " " + cy + ")"}>
      {petals(
        12,
        "M0 -13.2 C3.4 -11.2 4.3 -7.1 1.8 -4.2 C.9 -3.1 -.9 -3.1 -1.8 -4.2 C-4.3 -7.1 -3.4 -11.2 0 -13.2 Z",
        "#bd1f7c",
        "#64113f",
        .65
      )}
      {petals(
        12,
        "M0 -10.6 C2.6 -9.1 3.2 -6.1 1.4 -3.9 C.7 -3 -.7 -3 -1.4 -3.9 C-3.2 -6.1 -2.6 -9.1 0 -10.6 Z",
        "#8f2472",
        "#4d123e",
        .45,
        15
      )}
      {petals(
        12,
        "M0 -8.7 C2.5 -7.2 2.9 -4.7 1.2 -2.8 C.6 -2.1 -.6 -2.1 -1.2 -2.8 C-2.9 -4.7 -2.5 -7.2 0 -8.7 Z",
        "#f7f0e2",
        "#24101d",
        .55
      )}
      {petals(
        12,
        "M0 -6.7 C1.2 -5.7 1.4 -4.1 .5 -2.9 C.2 -2.5 -.2 -2.5 -.5 -2.9 C-1.4 -4.1 -1.2 -5.7 0 -6.7 Z",
        "none",
        "#bd1f7c",
        .65
      )}
      <circle r="3.15" fill="#160b12" stroke="#f7f0e2" strokeWidth=".8" />
      {Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * Math.PI * 2
        return <circle key={i} cx={Math.cos(a) * 1.65} cy={Math.sin(a) * 1.65} r=".62" fill="#e34ba0" />
      })}
      <circle r=".72" fill="#f7f0e2" />
    </g>
  )
  const sprig = (cx: number, cy: number, angle: number, k: string) => (
    <g key={k} transform={"translate(" + cx + " " + cy + ") rotate(" + angle + ")"}>
      <path
        d="M-6.4 0 H6.4 M-4.4 0 L-6.2 -3.2 M-1.5 0 L-2.8 -3.8 M1.4 0 L.2 -3.8 M4.3 0 L3 -3.2 M-4.4 0 L-6.2 3.2 M-1.5 0 L-2.8 3.8 M1.4 0 L.2 3.8 M4.3 0 L3 3.2"
        fill="none"
        stroke="#f2ead8"
        strokeWidth="1.05"
        strokeLinecap="round"
      />
      {[-6.2, -2.8, .2, 3].map((x, i) => (
        <g key={i} fill="#f2ead8">
          <circle cx={x} cy="-3.7" r=".72" />
          <circle cx={x} cy="3.7" r=".72" />
        </g>
      ))}
    </g>
  )
  const frameDiamond = (cx: number, cy: number, k: string) => (
    <path
      key={k}
      d={"M" + cx + " " + (cy - 2.3) + " L" + (cx + 2.3) + " " + cy + " L" + cx + " " + (cy + 2.3) + " L" + (cx - 2.3) + " " + cy + " Z"}
      fill="#f2ead8"
    />
  )
  const top = [21, ...along(62, 238, 6), 279]
  const side = [29, ...along(68, 332, 8), 371]
  const between = (pts: number[]) => pts.slice(0, -1).map((p, i) => (p + pts[i + 1]) / 2)
  return (
    <>
      <rect x="0" y="0" width="300" height="400" fill={C.golvani} />
      <rect x="1.5" y="9.5" width="297" height="381" fill="none" stroke="#bd1f7c" strokeWidth="1.6" opacity=".85" />
      <rect x="5.5" y="13.5" width="289" height="373" fill="none" stroke="#8b8f96" strokeWidth="2" strokeDasharray="4 3" />
      <rect x="10" y="18" width="280" height="364" fill="none" stroke="#34202c" strokeWidth="1.2" />
      {between(top).map((x, i) => sprig(x, 29, 0, "st" + i))}
      {between(top).map((x, i) => sprig(x, 371, 0, "sb" + i))}
      {between(side).map((y, i) => sprig(21, y, 90, "sl" + i))}
      {between(side).map((y, i) => sprig(279, y, 90, "sr" + i))}
      {top.map((x, i) => flower(x, 29, "t" + i))}
      {top.map((x, i) => flower(x, 371, "b" + i))}
      {side.slice(1, -1).map((y, i) => flower(21, y, "l" + i))}
      {side.slice(1, -1).map((y, i) => flower(279, y, "r" + i))}
      <rect x="35" y="43" width="230" height="314" fill="none" stroke="#f2ead8" strokeWidth="1.4" />
      <rect x="40" y="48" width="220" height="304" fill="none" stroke="#f2ead8" strokeWidth=".8" opacity=".75" />
      {along(54, 246, 14).map((x, i) => frameDiamond(x, 45.5, "ft" + i))}
      {along(54, 246, 14).map((x, i) => frameDiamond(x, 354.5, "fb" + i))}
      {along(64, 336, 19).map((y, i) => frameDiamond(37.5, y, "fl" + i))}
      {along(64, 336, 19).map((y, i) => frameDiamond(262.5, y, "fr" + i))}
    </>
  )
}

const DESIGNS: Record<CarpetKey, (p: { id: Ids }) => React.ReactNode> = {
  toranj: Toranj,
  kashan: Kashan,
  qashqai: Qashqai,
  termeh: Termeh,
  gelim: Gelim,
  lori: Lori,
  balochi: Balochi,
  golvani: Golvani,
}

function CarpetArt({ design, id }: { design: CarpetKey; id: Ids }) {
  const Design = DESIGNS[design]
  return (
    <>
      <defs>
        <filter id={id("n")} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="7" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.4 1" />
        </filter>
        <pattern id={id("w")} width="300" height="3" patternUnits="userSpaceOnUse">
          <rect width="300" height="1" fill="#000" opacity=".05" />
        </pattern>
        <radialGradient id={id("v")} cx="50%" cy="50%" r="72%">
          <stop offset="60%" stopColor="#000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000" stopOpacity=".22" />
        </radialGradient>
      </defs>
      <Design id={id} />
      <rect x="0" y="8" width="300" height="384" fill={"url(#" + id("w") + ")"} />
      <rect x="0" y="8" width="300" height="384" filter={"url(#" + id("n") + ")"} opacity=".1" />
      <rect x="0" y="0" width="300" height="400" fill={"url(#" + id("v") + ")"} />
    </>
  )
}

export function Carpet({ design, className }: { design: CarpetKey; className?: string }) {
  const base = useId().replace(/[^a-zA-Z0-9]/g, "")
  const id: Ids = (name) => base + name
  return (
    <svg viewBox="0 0 300 400" preserveAspectRatio="none" className={className} aria-hidden>
      <CarpetArt design={design} id={id} />
    </svg>
  )
}

// Standalone SVG markup of a design, for server-side rasterizing (the OG
// share image). The Carpet wrapper above needs useId for its defs, replaced
// here by a fixed prefix.
export function carpetSvg(design: CarpetKey, width: number, height: number) {
  const id: Ids = (name) => "og" + name
  return serializeSvg(
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox="0 0 300 400" preserveAspectRatio="none">
      <CarpetArt design={design} id={id} />
    </svg>
  )
}
