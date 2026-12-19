"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { CARPETS, CDN_BASE, ITEMS, designImage, itemArtImage, type CarpetKey, type ItemKind } from "@/lib/catalog"

type Tile = { id: string; name: string; design: string; image?: string | null; snow: boolean; itemCount: number; items: [string, number, number][] }
type Point = { x: number; y: number }
const palettes = new Map([
  ["toranj", ["#922e3b", "#efbb70"]],
  ["kashan", ["#203963", "#f2c68f"]],
  ["qashqai", ["#b44629", "#ffe39a"]],
  ["termeh", ["#176563", "#f5ca91"]],
  ["gelim", ["#c79153", "#702437"]],
  ["lori", ["#702340", "#eba178"]],
  ["balochi", ["#392840", "#e57c59"]],
  ["golvani", ["#244842", "#e8b76e"]],
])
const near = 150
// Real carpet/item art from the CDN, decoded once and shared by every
// tile: 8 carpets + 18 items total, however many sofrehs are on screen.
// Uploaded sofreh photos load lazily, only when their tile is visible.
const art = new Map<string, HTMLImageElement>()
let artReady: (() => void) | undefined
function loadArt(key: string, src: string) {
  let img = art.get(key)
  if (img) return img
  img = new Image()
  img.decoding = "async"
  img.onload = () => artReady?.()
  img.src = src
  art.set(key, img)
  return img
}
function preloadArt() {
  for (const k of Object.keys(CARPETS) as CarpetKey[]) loadArt("d:" + k, designImage(k, 240))
  for (const k of Object.keys(ITEMS) as ItemKind[]) loadArt("i:" + k, itemArtImage(k))
}
const ready = (img?: HTMLImageElement) => !!img && img.complete && img.naturalWidth > 0
const aspect = 4 / 3

function sample(count: number): Tile[] {
  let seed = 1403
  const rand = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2 ** 32
  const designs = [...palettes.keys()], kinds = Object.keys(ITEMS)
  const pick = (list: string[]) => list[Math.floor(rand() * list.length)]
  return Array.from({ length: count }, (_, i) => {
    const itemCount = 3 + Math.floor(rand() * 12)
    return { id: String(i), name: "سفره‌ی " + pick(["یلدا","هادی","مریم","بهار","سارا","آرمان"]) + " " + (i+1).toLocaleString("fa"),
      design: pick(designs), snow: rand() < .12, itemCount,
      items: Array.from({length: itemCount}, () => [pick(kinds), .12 + rand() * .76, .1 + rand() * .72]) }
  })
}

function paint(c: CanvasRenderingContext2D, tile: Tile, x: number, y: number, w: number, font: string) {
  const h = w * aspect
  const [base, thread] = palettes.get(tile.design) ?? ["#59355a", "#edc899"]
  c.fillStyle = base
  c.fillRect(x,y,w+.5,h+.5)
  const carpet = tile.design === "upload"
    ? (tile.image ? loadArt("u:" + tile.id, CDN_BASE + "/api/sofreh/" + tile.id + "/image?v=" + tile.image.replace(/\.webp$/, "")) : undefined)
    : art.get("d:" + tile.design)
  if (ready(carpet)) {
    // cover-fit, like the board
    const scale = Math.max(w / carpet!.naturalWidth, h / carpet!.naturalHeight)
    const sw = w / scale, sh = h / scale
    c.drawImage(carpet!, (carpet!.naturalWidth - sw) / 2, (carpet!.naturalHeight - sh) / 2, sw, sh, x, y, w + .5, h + .5)
    if (w < 46) return
    paintItems(c, tile, x, y, w, h, font)
    return
  }
  c.strokeStyle = thread
  c.lineWidth = w*.035
  c.strokeRect(x+w*.044,y+w*.044,w*.912,h-w*.088)
  c.fillStyle = thread
  for (let i=1; i<=3; i++) {
    c.fillRect(x+w*(i/4-.025),y,w*.05,w*.09)
    c.fillRect(x+w*(i/4-.025),y+h-w*.09,w*.05,w*.09)
  }
  if (w < 46) return
  c.lineWidth = w*.009
  c.strokeRect(x+w*.083,y+w*.083,w*.834,h-w*.166)
  c.beginPath()
  c.moveTo(x+w*.5,y+h*.22)
  c.lineTo(x+w*.79,y+h*.5)
  c.lineTo(x+w*.5,y+h*.78)
  c.lineTo(x+w*.21,y+h*.5)
  c.closePath()
  c.stroke()
  paintItems(c, tile, x, y, w, h, font)
}

function paintItems(c: CanvasRenderingContext2D, tile: Tile, x: number, y: number, w: number, h: number, font: string) {
  for (const [kind,u,v] of tile.items) {
    const img = w >= 64 ? art.get("i:" + kind) : undefined
    if (ready(img)) {
      const size = w * .17
      c.drawImage(img!, x + u * w - size / 2, y + v * h - size / 2, size, size)
    } else {
      c.fillStyle = "#fff1bf"
      c.beginPath()
      c.arc(x+u*w,y+v*h,w*.025,0,Math.PI*2)
      c.fill()
    }
  }
  if (w < near) return
  c.fillStyle = "#170e19dc"
  c.fillRect(x+.095*w,y+h*.83,.81*w,h*.095)
  c.fillStyle = "#fff4d6"
  c.font = "bold "+Math.min(24,w*.077)+"px "+font
  c.fillText((tile.snow ? "❄ " : "") + tile.name,x+w/2,y+h*.88,w*.75)
}

function gesture(points: Map<number, Point>) {
  const [a, b = a] = points.values()
  return { x: (a.x+b.x)/2, y: (a.y+b.y)/2, distance: Math.hypot(a.x-b.x,a.y-b.y) }
}

export default function PublicCanvas() {
  const surface = useRef<HTMLCanvasElement>(null)
  const [data,setData] = useState<{tiles: Tile[]; demo: boolean}>()
  const [failed,setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const n = Number(new URLSearchParams(location.search).get("demo"))
    async function load() {
      if (Number.isInteger(n) && n > 0) return {tiles: sample(Math.min(n,5000)), demo:true}
      const res = await fetch("/api/public-sofrehs",{signal:controller.signal})
      if (!res.ok) throw Error()
      return {tiles: await res.json() as Tile[], demo:false}
    }
    load().then(result => { if (!controller.signal.aborted) setData(result) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!data?.tiles.length) return
    const {tiles,demo} = data
    preloadArt()
    const canvas = surface.current!
    const c = canvas.getContext("2d")!
    const font = getComputedStyle(canvas).fontFamily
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
    artReady = () => { if(!signal.aborted) refresh() }
    document.fonts.ready.then(()=>{ if(!signal.aborted) refresh() })
    return ()=>{ events.abort(); observer.disconnect(); cancelAnimationFrame(frame); artReady = undefined }
  },[data])

  return (
    <main dir="rtl" className="fixed inset-0 bg-[#150f18] p-3 text-[#fff2cf]">
      <div className="relative h-full overflow-hidden rounded-2xl border border-[#c79959]/50">
        <canvas ref={surface} aria-label="سفره‌های عمومی" className="block size-full touch-none cursor-grab active:cursor-grabbing" />
        <header className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
          <div className="rounded-xl bg-[#1c111bee] px-4 py-2 shadow-lg">
            <h1 className="font-bold">همه سفره‌ها، یک سفره</h1>
            {data && <p className="text-xs text-[#efbf7c]">{data.tiles.length.toLocaleString("fa")} سفره{data.demo && " نمایشی"}</p>}
          </div>
          <Link href="/" className="pointer-events-auto rounded-xl bg-[#1c111bee] px-4 py-2 text-sm">خانه ←</Link>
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
    </main>
  )
}
