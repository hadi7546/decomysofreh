import { CDN_BASE, designImage, itemArtImage, type CarpetKey, type ItemKind } from "@/lib/catalog"

export function normalize(name: string) {
  return name.toLowerCase().replace(/ي/g, "ی").replace(/ك/g, "ک")
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 1776))
    .replace(/[\s\u200cـ\u064b-\u065f]/g, "")
}

export type Tile = { id: string; name: string; searchName: string; design: string; dots?: string; image?: string }
// Wire order matches backend publicItemKinds; one color per item kind.
export const itemKinds = ["watermelon","pomegranate","ajil","tangerine","persimmon","beetroot","candle","tea","teaglass","divan","shirini","basloogh","masghati","pumpkin","termeh","chocolate","pinecone","flowerpot"] as const
export const itemColors: Record<string, string> = {
  watermelon: "#e5484d", pomegranate: "#c81e3a", ajil: "#d9a441", tangerine: "#f08c2e",
  persimmon: "#e86a17", beetroot: "#a4133c", candle: "#ffd166", tea: "#8a5a2b",
  teaglass: "#e0a458", divan: "#3e7cb1", shirini: "#f4a7c3", basloogh: "#e8dcc3",
  masghati: "#f2e3a1", pumpkin: "#dd7e1f", termeh: "#2a9d8f", chocolate: "#7b4b2a",
  pinecone: "#f5c542", flowerpot: "#e56b9f",
}
const dotsCache = new Map<string, { x: number; y: number; kind: ItemKind }[]>()
export function decodeDots(dots?: string): { x: number; y: number; kind: ItemKind }[] {
  if (!dots) return []
  const hit = dotsCache.get(dots)
  if (hit) return hit
  try {
    const bin = atob(dots)
    const out = []
    for (let i = 0; i + 2 < bin.length; i += 3)
      out.push({ x: bin.charCodeAt(i) / 255, y: bin.charCodeAt(i + 1) / 255, kind: itemKinds[bin.charCodeAt(i + 2)] ?? "ajil" })
    if (dotsCache.size >= 5000) dotsCache.clear()
    dotsCache.set(dots, out)
    return out
  } catch { return [] }
}

export const designPalettes = new Map([
  ["toranj", ["#922e3b", "#efbb70"]],
  ["kashan", ["#203963", "#f2c68f"]],
  ["qashqai", ["#b44629", "#ffe39a"]],
  ["termeh", ["#176563", "#f5ca91"]],
  ["gelim", ["#c79153", "#702437"]],
  ["lori", ["#702340", "#eba178"]],
  ["balochi", ["#392840", "#e57c59"]],
  ["golvani", ["#244842", "#e8b76e"]],
])
export const aspect = 4 / 3

// Preview seed only: design mix mirrors the live eligible sofrehs
// (opt-in + built-in design, counted 2026-12-20).
const sampleDesigns = [
  ...Array(256).fill("balochi"), ...Array(194).fill("toranj"),
  ...Array(178).fill("kashan"), ...Array(178).fill("golvani"),
  ...Array(118).fill("termeh"), ...Array(42).fill("lori"),
  ...Array(23).fill("gelim"), ...Array(21).fill("qashqai"),
]
export function sampleTiles(count: number): Tile[] {
  let seed = 1403
  const rand = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2 ** 32
  const pick = (list: string[]) => list[Math.floor(rand() * list.length)]
  return Array.from({ length: count }, (_, i) => {
    const items = Math.floor(rand() * 200)
    const bytes = Array.from({ length: Math.min(items, 35) * 3 }, (_, j) =>
      j % 3 === 2 ? Math.floor(rand() * itemKinds.length) : Math.floor(20 + rand() * 215))
    const name = "سفره‌ی " + pick(["یلدا","هادی","مریم","بهار","سارا","آرمان"]) + " " + (i+1).toLocaleString("fa")
    return { id: String(i), name, searchName: normalize(name), design: pick(sampleDesigns), dots: btoa(String.fromCharCode(...bytes)) }
  })
}

// A cheap motif per built-in design so tiles read as their own carpet
// (palette + pattern), never a custom uploaded image.
function motif(c: CanvasRenderingContext2D, design: string, x: number, y: number, w: number, h: number) {
  const cx = x + w / 2, cy = y + h / 2
  c.lineWidth = Math.max(1, w * .025)
  const diamond = (dx: number, dy: number, r: number) => {
    c.beginPath(); c.moveTo(dx, dy - r); c.lineTo(dx + r * .7, dy); c.lineTo(dx, dy + r); c.lineTo(dx - r * .7, dy); c.closePath(); c.stroke()
  }
  switch (design) {
    case "toranj":
      diamond(cx, cy, h * .3); diamond(cx, cy, h * .17)
      c.beginPath(); c.arc(cx, cy, w * .045, 0, 7); c.fill()
      break
    case "kashan":
      c.beginPath(); c.arc(cx, cy, h * .26, 0, 7); c.stroke()
      c.beginPath(); c.arc(cx, cy, h * .13, 0, 7); c.stroke()
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; c.beginPath(); c.arc(cx + Math.cos(a) * h * .36, cy + Math.sin(a) * h * .36, w * .03, 0, 7); c.fill() }
      break
    case "qashqai":
      for (let r = 0; r < 3; r++) {
        c.beginPath()
        for (let i = 0; i <= 4; i++) c.lineTo(x + w * (.14 + i * .18), y + h * (.28 + r * .22) + (i % 2 ? -h * .06 : h * .06))
        c.stroke()
      }
      break
    case "termeh":
      for (const [fx, fy] of [[.3, .32], [.7, .32], [.5, .55], [.3, .78], [.7, .78]]) {
        c.beginPath(); c.ellipse(x + w * fx, y + h * fy, w * .07, h * .1, .5, 0, 7); c.stroke()
      }
      break
    case "gelim":
      for (let r = 0; r < 4; r++) c.fillRect(x + w * .12, y + h * (.2 + r * .17), w * .76, Math.max(1, h * .045))
      break
    case "lori":
      for (const fx of [.28, .5, .72]) for (const fy of [.3, .55, .8]) {
        c.beginPath()
        c.moveTo(x + w * fx - w * .07, y + h * fy - h * .07); c.lineTo(x + w * fx + w * .07, y + h * fy + h * .07)
        c.moveTo(x + w * fx + w * .07, y + h * fy - h * .07); c.lineTo(x + w * fx - w * .07, y + h * fy + h * .07)
        c.stroke()
      }
      break
    case "balochi":
      for (const fx of [.26, .5, .74]) for (const fy of [.28, .52, .76]) diamond(x + w * fx, y + h * fy, h * .09)
      break
    default: // golvani
      for (const fx of [.28, .5, .72]) for (const fy of [.3, .55, .8]) {
        c.beginPath(); c.arc(x + w * fx, y + h * fy, w * .055, 0, 7); c.stroke()
        c.beginPath(); c.arc(x + w * fx, y + h * fy, w * .02, 0, 7); c.fill()
      }
  }
}

function sprite(width: number, height: number) {
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  return canvas.getContext("2d")!
}

// Draw the fallback once per design, even when thousands of tiles are visible.
function woven(design: string, base: string, thread: string) {
  const c = sprite(240, 320)
  c.fillStyle = base
  c.fillRect(0, 0, 240, 320)
  c.strokeStyle = c.fillStyle = thread
  c.globalAlpha = .7
  c.lineWidth = 3
  c.strokeRect(7, 7, 226, 306)
  c.strokeRect(20, 20, 200, 280)
  for (let i = 0; i < 30; i++) {
    c.fillRect(12, 13 + i * 10, 4, 4)
    c.fillRect(224, 13 + i * 10, 4, 4)
    if (i < 20) {
      c.fillRect(23 + i * 10, 12, 4, 4)
      c.fillRect(23 + i * 10, 304, 4, 4)
    }
  }
  c.globalAlpha = .46
  motif(c, design, 0, 0, 240, 320)
  return c.canvas
}

// One opaque pixel per tile. Unused cells in the last row stay transparent.
export function createOverview(tiles: Tile[], cols: number, rows: number) {
  const c = sprite(cols, rows)
  const pixels = c.createImageData(cols, rows)
  const colors = new Map<string, number>()
  for (const [design, [base]] of designPalettes) colors.set(design, parseInt(base.slice(1), 16))
  for (let i = 0; i < tiles.length; i++) {
    const rgb = colors.get(tiles[i].design)!
    pixels.data[i * 4] = rgb >> 16
    pixels.data[i * 4 + 1] = (rgb >> 8) & 255
    pixels.data[i * 4 + 2] = rgb & 255
    pixels.data[i * 4 + 3] = 255
  }
  c.putImageData(pixels, 0, 0)
  return c.canvas
}

export function createPainter(c: CanvasRenderingContext2D, refresh: () => void) {
  const carpets = new Map<string, CanvasImageSource>()
  const beads = new Map<string, HTMLCanvasElement>()
  const icons = new Map<string, HTMLImageElement>()
  function load(src: string, ready: (image: HTMLImageElement) => void) {
    const image = new Image()
    image.onload = () => {
      ready(image)
      refresh()
    }
    image.src = src
  }
  for (const [design, [base, thread]] of designPalettes) {
    carpets.set(design, woven(design, base, thread))
    load(designImage(design as CarpetKey, 240), image => carpets.set(design, image))
  }
  for (const kind of itemKinds) {
    const dot = sprite(32, 32)
    dot.beginPath()
    dot.arc(16, 16, 13, 0, 2 * Math.PI)
    dot.fillStyle = itemColors[kind]
    dot.fill()
    dot.strokeStyle = "#351622"
    dot.lineWidth = 5
    dot.stroke()
    dot.strokeStyle = "#ffedbd"
    dot.lineWidth = 2
    dot.stroke()
    dot.fillStyle = "#ffffff99"
    dot.fillRect(10, 9, 5, 4)
    beads.set(kind, dot.canvas)
  }
  const photos = new Map<string, HTMLImageElement>()
  const photoWanted = new Set<string>()
  let requested = false
  return function paint(tile: Tile, x: number, y: number, w: number) {
    const gap = Math.max(0, Math.min(6, (w - 34) * .04))
    const h = w * aspect - gap
    w -= gap
    x += gap / 2
    y += gap / 2
    if (gap > 1) {
      c.fillStyle = "#170c11aa"
      c.fillRect(x, y + gap * .7, w, h)
    }
    // Custom uploaded photo, loaded lazily once the tile is big enough
    // to read; the built-in palette shows until it arrives.
    let photo: HTMLImageElement | undefined
    if (tile.image && w >= 24) {
      photo = photos.get(tile.id)
      if (!photo && !photoWanted.has(tile.id)) {
        photoWanted.add(tile.id)
        load(CDN_BASE + "/api/sofreh/" + tile.id + "/image?v=" + tile.image.replace(/\.webp$/, ""),
          image => photos.set(tile.id, image))
      }
    }
    if (photo) {
      const scale = Math.max(w / photo.width, h / photo.height)
      const sw = w / scale, sh = h / scale
      c.drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) / 2, sw, sh, x, y, w + .45, h + .45)
    } else {
      c.drawImage(carpets.get(tile.design)!, x, y, w + .45, h + .45)
    }
    if (w < 24 || !tile.dots) return
    const detailed = w >= 72
    if (detailed && !requested) {
      requested = true
      for (const kind of itemKinds) load(itemArtImage(kind), image => icons.set(kind, image))
    }
    const dots = decodeDots(tile.dots)
    if (!dots.length) return
    const maxDots = w < 32 ? 6 : w < 48 ? 12 : dots.length
    const stride = Math.max(1, Math.ceil(dots.length / maxDots))
    c.save()
    c.beginPath()
    c.rect(x, y, w, h)
    c.clip()
    for (let i = 0; i < dots.length; i += stride) {
      const dot = dots[i]
      const icon = detailed && icons.get(dot.kind)
      const size = icon ? w * .15 : Math.max(2.5, w * .1)
      c.drawImage(icon || beads.get(dot.kind)!, x + dot.x * w - size / 2, y + dot.y * h - size / 2, size, size)
    }
    c.restore()
  }
}
