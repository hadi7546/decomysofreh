"use client"

import { useEffect, useRef } from "react"

type Tile = { id: string; name: string; items: number }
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
const aspect = 4 / 3

export function sampleTiles(count: number): Tile[] {
  let seed = 1403
  const rand = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2 ** 32
  const pick = (list: string[]) => list[Math.floor(rand() * list.length)]
  return Array.from({ length: count }, (_, i) => ({ id: String(i),
    name: "سفره‌ی " + pick(["یلدا","هادی","مریم","بهار","سارا","آرمان"]) + " " + (i+1).toLocaleString("fa"),
    items: Math.floor(rand() * 200) }))
}

const paletteList = [...palettes.values()]
function paint(c: CanvasRenderingContext2D, tile: Tile, x: number, y: number, w: number, font: string) {
  const h = w * aspect
  let hash = 0
  for (let i = 0; i < tile.id.length; i++) hash = (hash * 31 + tile.id.charCodeAt(i)) >>> 0
  const [base, thread] = paletteList[hash % paletteList.length]
  c.fillStyle = base
  c.fillRect(x, y, w + .5, h + .5)
  if (w < 18) return
  c.strokeStyle = thread
  c.lineWidth = Math.max(1, w * .03)
  c.strokeRect(x + w * .06, y + w * .06, w * .88, h - w * .12)
  if (w < near) return
  // Up close a tile shows only the sofreh name and its item count.
  c.fillStyle = "#170e19dc"
  c.fillRect(x + .07 * w, y + h * .76, .86 * w, h * .18)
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
// every opt-in public sofreh is one tile, pan + pinch/wheel zoom, tap a
// tile up close to enter that sofreh.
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
    return ()=>{ events.abort(); observer.disconnect(); cancelAnimationFrame(frame); }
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
