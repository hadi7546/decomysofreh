import { useId } from "react"

import type { CarpetKey } from "@/lib/catalog"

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

const DESIGNS: Record<CarpetKey, (p: { id: Ids }) => React.ReactNode> = {
  toranj: Toranj,
  kashan: Kashan,
  qashqai: Qashqai,
  termeh: Termeh,
  gelim: Gelim,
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
// share image). Next blocks react-dom/server in app routes, so the element
// tree is serialized by hand; the design components are pure and hook-free,
// only the Carpet wrapper above needs useId, replaced here by a fixed prefix.
const KEEP_CAMEL = new Set(["viewBox", "preserveAspectRatio", "patternUnits", "baseFrequency", "numOctaves"])
const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;")

function serialize(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return ""
  if (typeof node === "string" || typeof node === "number") return esc(String(node))
  if (Array.isArray(node)) return node.map(serialize).join("")
  const el = node as React.ReactElement<Record<string, unknown>>
  if (typeof el.type === "function") return serialize((el.type as (p: Record<string, unknown>) => React.ReactNode)(el.props))
  if (typeof el.type !== "string") return serialize(el.props.children as React.ReactNode) // fragment
  const attrs = Object.entries(el.props)
    .filter(([k, v]) => k !== "children" && v != null && v !== false)
    .map(([k, v]) => {
      const name = k === "className" ? "class" : KEEP_CAMEL.has(k) ? k : k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())
      return ` ${name}="${esc(v === true ? "true" : String(v))}"`
    })
    .join("")
  const children = serialize(el.props.children as React.ReactNode)
  return children ? `<${el.type}${attrs}>${children}</${el.type}>` : `<${el.type}${attrs}/>`
}

export function carpetSvg(design: CarpetKey, width: number, height: number) {
  const id: Ids = (name) => "og" + name
  return serialize(
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox="0 0 300 400" preserveAspectRatio="none">
      <CarpetArt design={design} id={id} />
    </svg>
  )
}
