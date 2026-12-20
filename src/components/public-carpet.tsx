"use client"

import { useEffect, useRef } from "react"

import { designImage, itemArtImage, type CarpetKey, type ItemKind } from "@/lib/catalog"

export type Tile = { id: string; name: string; items: number; design: string; dots?: string }
// Wire order matches backend publicItemKinds; one color per item kind.
export const itemKinds = ["watermelon","pomegranate","ajil","tangerine","persimmon","beetroot","candle","tea","teaglass","divan","shirini","basloogh","masghati","pumpkin","termeh","chocolate","pinecone","flowerpot"] as const
export const itemColors: Record<string, string> = {
  watermelon: "#e5484d", pomegranate: "#c81e3a", ajil: "#d9a441", tangerine: "#f08c2e",
  persimmon: "#e86a17", beetroot: "#a4133c", candle: "#ffd166", tea: "#8a5a2b",
  teaglass: "#e0a458", divan: "#3e7cb1", shirini: "#f4a7c3", basloogh: "#e8dcc3",
  masghati: "#f2e3a1", pumpkin: "#dd7e1f", termeh: "#2a9d8f", chocolate: "#7b4b2a",
  pinecone: "#f5c542", flowerpot: "#e56b9f",
}
const dotsCache = new Map<string, { x: number; y: number; kind: string }[]>()
export function decodeDots(dots?: string): { x: number; y: number; kind: string }[] {
  if (!dots) return []
  const hit = dotsCache.get(dots)
  if (hit) return hit
  try {
    const bin = atob(dots)
    const out = []
    for (let i = 0; i + 2 < bin.length; i += 3)
      out.push({ x: bin.charCodeAt(i) / 255, y: bin.charCodeAt(i + 1) / 255, kind: itemKinds[bin.charCodeAt(i + 2)] ?? "ajil" })
    dotsCache.set(dots, out)
    return out
  } catch { return [] }
}
type Point = { x: number; y: number }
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
// Real art, loaded once: 8 built-in carpet designs + 18 item icons
// from the CDN (immutable, year-cached). Tiles fall back to palette +
// motif until an image arrives, so first paint never waits on network.
const artCache = new Map<string, HTMLImageElement>()
let artReady: (() => void) | undefined
function art(src: string): HTMLImageElement | undefined {
  let img = artCache.get(src)
  if (!img) {
    img = new Image()
    img.onload = () => artReady?.()
    img.src = src
    artCache.set(src, img)
  }
  return img.complete && img.naturalWidth ? img : undefined
}
// Glowing-pearl sprite per item color, pre-rendered once: far tiles
// drawImage these instead of building 35k gradients a frame.
const pearlCache = new Map<string, HTMLCanvasElement>()
function pearl(color: string): HTMLCanvasElement {
  let sprite = pearlCache.get(color)
  if (!sprite) {
    sprite = document.createElement("canvas")
    sprite.width = sprite.height = 32
    const g = sprite.getContext("2d")!
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16)
    grad.addColorStop(0, "#fffbeedd")
    grad.addColorStop(.28, color)
    grad.addColorStop(.55, color + "88")
    grad.addColorStop(1, color + "00")
    g.fillStyle = grad
    g.fillRect(0, 0, 32, 32)
    g.beginPath(); g.arc(13, 12, 3.2, 0, 7); g.fillStyle = "#ffffffcc"; g.fill()
    pearlCache.set(color, sprite)
  }
  return sprite
}
const near = 150
const aspect = 4 / 3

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
    return { id: String(i),
      name: "سفره‌ی " + pick(["یلدا","هادی","مریم","بهار","سارا","آرمان"]) + " " + (i+1).toLocaleString("fa"),
      items, design: pick(sampleDesigns), dots: btoa(String.fromCharCode(...bytes)) }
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

function paint(c: CanvasRenderingContext2D, tile: Tile, x: number, y: number, w: number, font: string) {
  const h = w * aspect
  const [base, thread] = designPalettes.get(tile.design) ?? designPalettes.get("toranj")!
  c.fillStyle = base
  c.fillRect(x, y, w + .5, h + .5)
  if (w < 18) return
  // The real built-in carpet art once loaded; palette + motif before.
  const carpet = w >= 28 ? art(designImage(tile.design as CarpetKey, 240)) : undefined
  if (carpet) {
    c.drawImage(carpet, x, y, w + .5, h + .5)
  } else {
    c.strokeStyle = thread
    c.fillStyle = thread
    c.lineWidth = Math.max(1, w * .03)
    c.strokeRect(x + w * .06, y + w * .06, w * .88, h - w * .12)
    if (w >= 36) motif(c, tile.design, x, y, w, h)
  }
  // Items at their real positions: glowing pearls from afar, the
  // actual item icon up close.
  if (w >= 24 && tile.dots) {
    for (const d of decodeDots(tile.dots)) {
      const px = x + d.x * w, py = y + d.y * h
      const icon = w >= 92 ? art(itemArtImage(d.kind as ItemKind)) : undefined
      if (icon) {
        const s = w * .17
        c.beginPath(); c.ellipse(px, py + s * .38, s * .34, s * .12, 0, 0, 7)
        c.fillStyle = "#00000038"; c.fill()
        c.drawImage(icon, px - s / 2, py - s / 2, s, s)
      } else {
        const s = Math.max(5, w * .11)
        c.drawImage(pearl(itemColors[d.kind]), px - s / 2, py - s / 2, s, s)
      }
    }
  }
  if (w < near) return
  // Up close a tile shows only the sofreh name and its item count.
  c.fillStyle = "#170e19d9"
  c.beginPath(); c.roundRect(x + .07 * w, y + h * .76, .86 * w, h * .18, w * .045); c.fill()
  c.strokeStyle = "#efbf7c66"; c.lineWidth = 1; c.stroke()
  c.fillStyle = "#fff4d6"
  c.font = "bold " + Math.min(24, w * .085) + "px " + font
  c.fillText(tile.name, x + w / 2, y + h * .825, w * .8)
  c.font = Math.min(20, w * .07) + "px " + font
  c.fillStyle = "#efbf7c"
  c.fillText(tile.items.toLocaleString("fa") + " چیدنی", x + w / 2, y + h * .9, w * .8)
}

function gesture(points: Map<number, Point>) {
  const [a, b = a] = points.values()
  return { x: (a.x+b.x)/2, y: (a.y+b.y)/2, distance: Math.hypot(a.x-b.x,a.y-b.y) }
}

export type CarpetTile = Tile

// The previous giant-sofreh canvas, brought back as a rectangular carpet:
// every eligible public sofreh (opt-in + built-in design, no custom
// image) is one tile in its own carpet palette/pattern, pan +
// pinch/wheel zoom, tap a tile up close to enter that sofreh.
export function PublicCarpet({ tiles: given, demo }: { tiles: Tile[]; demo?: boolean }) {
  const surface = useRef<HTMLCanvasElement>(null)
  const data = given.length ? { tiles: given, demo: !!demo } : undefined
  const failed = false

  useEffect(() => {
    if (!data?.tiles.length) return
    const {tiles,demo} = data
    const canvas = surface.current!
    const c = canvas.getContext("2d")!
    const font = getComputedStyle(canvas).fontFamily
    artReady = () => refresh()
    const cols = Math.ceil(Math.sqrt(tiles.length*aspect))
    const rows = Math.ceil(tiles.length/cols)
    let width=0,height=0,x=0,y=0,w=0,frame=0
    function draw() {
      frame=0
      const h=w*aspect
      c.clearRect(0,0,width,height)
      const right=Math.min(cols,Math.ceil((width-x)/w))
      const bottom=Math.min(rows,Math.ceil((height-y)/h))
      for(let r=Math.max(0,Math.floor(-y/h)); r<bottom; r++) {
        for(let col=Math.max(0,Math.floor(-x/w)); col<right; col++) {
          const tile=tiles[r*cols+col]
          if(tile) paint(c,tile,x+col*w,y+r*h,w,font)
        }
      }
    }
    function refresh() {
      x=Math.max(width*.15-cols*w,Math.min(width*.85,x))
      y=Math.max(height*.15-rows*w*aspect,Math.min(height*.85,y))
      if(!frame) frame=requestAnimationFrame(draw)
    }
    const observer=new ResizeObserver(() => {
      const dpr=Math.min(devicePixelRatio,matchMedia("(pointer: coarse)").matches?1.5:2)
      x+=(canvas.clientWidth-width)/2
      y+=(canvas.clientHeight-height)/2
      width=canvas.clientWidth
      height=canvas.clientHeight
      if(!w) {
        w=Math.min(260,Math.max(32,Math.min(width*.88/cols,height*.78/rows/aspect)))
        x-=cols*w/2
        y-=rows*w*aspect/2
      }
      canvas.width=Math.ceil(width*dpr)
      canvas.height=Math.ceil(height*dpr)
      c.setTransform(dpr,0,0,dpr,0,0)
      c.textAlign="center"
      c.textBaseline="middle"
      refresh()
    })
    observer.observe(canvas)
    function move(from:Point,to:Point,factor:number) {
      if(!w) return
      const next=Math.max(7,Math.min(540,w*factor))
      x=to.x+(x-from.x)*next/w
      y=to.y+(y-from.y)*next/w
      w=next
      refresh()
    }
    const point=(e:MouseEvent)=>({x:e.offsetX,y:e.offsetY})
    const pointers=new Map<number,Point>()
    let start:Point | undefined
    const events=new AbortController()
    const {signal}=events
    canvas.addEventListener("wheel",e=>{
      e.preventDefault()
      const p=point(e)
      move(p,p,Math.exp(-e.deltaY*(e.deltaMode ? .05 : .002)))
    },{passive:false,signal})
    canvas.addEventListener("pointerdown",e=>{
      if(e.button!==0) return
      canvas.setPointerCapture(e.pointerId)
      start=pointers.size ? undefined : point(e)
      pointers.set(e.pointerId,point(e))
    },{signal})
    canvas.addEventListener("pointermove",e=>{
      if(!pointers.has(e.pointerId)) return
      const before=gesture(pointers)
      const p=point(e)
      if(start && Math.hypot(p.x-start.x,p.y-start.y)>5) start=undefined
      pointers.set(e.pointerId,p)
      const after=gesture(pointers)
      move(before,after,before.distance && after.distance ? after.distance/before.distance : 1)
    },{signal})
    canvas.addEventListener("lostpointercapture",e=>pointers.delete(e.pointerId),{signal})
    canvas.addEventListener("pointerup",e=>{
      if(!pointers.delete(e.pointerId) || !start || demo || w<near) return
      const col=Math.floor((e.offsetX-x)/w), row=Math.floor((e.offsetY-y)/(w*aspect))
      const tile=tiles[row*cols+col]
      if(col>=0 && col<cols && tile) location.assign("/s/"+encodeURIComponent(tile.id))
    },{signal})
    document.fonts.ready.then(()=>{ if(!signal.aborted) refresh() })
    return ()=>{ artReady = undefined; events.abort(); observer.disconnect(); cancelAnimationFrame(frame); }
  },[data])

  return (
    <div dir="rtl" className="rounded-[28px] bg-[#150f18] p-2 text-[#fff2cf] shadow-2xl sm:p-3">
      <div className="relative h-[62svh] min-h-[380px] overflow-hidden rounded-[20px] border border-[#c79959]/50 sm:h-[68svh]">
        <canvas ref={surface} aria-label="سفره‌های عمومی" className="block size-full touch-none cursor-grab active:cursor-grabbing" />
        <header className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
          <div className="rounded-xl bg-[#1c111bee] px-4 py-2 shadow-lg">
            <h1 className="font-bold">همه سفره‌ها، یک سفره</h1>
            {data && <p className="text-xs text-[#efbf7c]">{data.tiles.length.toLocaleString("fa")} سفره{data.demo && " نمایشی"}</p>}
          </div>
        </header>
        {data?.tiles.length ? (
          <p className="pointer-events-none absolute inset-x-3 bottom-3 mx-auto w-fit rounded-xl bg-[#1c111bee] px-4 py-2 text-center text-xs leading-6">
            با کشیدن جابه‌جا شو و با چرخ ماوس یا دو انگشت زوم کن
            {!data.demo && <><br/>از نزدیک روی سفره بزن تا واردش بشی</>}
          </p>
        ) : (
          <div className="absolute inset-x-6 top-1/2 -translate-y-1/2 text-center leading-8">
            {failed ? "دریافت سفره‌ها ممکن نشد. دوباره تلاش کن." : !data ? "در حال چیدن سفره‌ها…" :
              <>سفره‌های عمومی اینجا نمایش داده می‌شن.<br/>از تنظیمات سفره‌ت، «سفره عمومی» رو روشن کن.</>}
          </div>
        )}
      </div>
    </div>
  )
}
