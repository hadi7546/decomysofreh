"use client"

import { useEffect, useRef, useState } from "react"

// The public page is ONE daily snapshot image rendered on the server
// (all eligible public sofrehs, carpets + items baked in), stored and
// regenerated once a day. The phone only pans/zooms that image — GPU
// transform, no per-tile drawing. The JSON sidecar carries the grid
// geometry and tile names so a tap up close opens that sofreh.
type Meta = {
  cols: number; rows: number; tileW: number; tileH: number
  width: number; height: number; count: number; generatedAt: number
  tiles: [string, string, number][]
}

// Local preview only (no backend): geometry of the sample snapshot
// rendered by the backend test, so `next dev` shows the real thing.
const DEV_META: Meta = {
  cols: 37, rows: 28, tileW: 96, tileH: 128, width: 3552, height: 3584,
  count: 1010, generatedAt: 0,
  tiles: Array.from({ length: 1010 }, (_, i) => ["seed" + i, "سفره‌ی یلدا " + (i + 1).toLocaleString("fa"), 35]),
}

type Point = { x: number; y: number }
const gesture = (points: Map<number, Point>) => {
  const [a, b = a] = points.values()
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) }
}

export function PublicSnapshot() {
  const box = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLImageElement>(null)
  const [meta, setMeta] = useState<Meta | null>(null)
  const [demo, setDemo] = useState(false)
  const [label, setLabel] = useState<{ name: string; items: number; x: number; y: number } | null>(null)
  const view = useRef({ scale: 0, x: 0, y: 0 })

  useEffect(() => {
    fetch("/api/public-snapshot.json")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setMeta)
      .catch(() => {
        if (process.env.NODE_ENV === "development") { setMeta(DEV_META); setDemo(true) }
      })
  }, [])

  useEffect(() => {
    if (!meta || !box.current || !img.current) return
    const el = box.current, image = img.current
    const v = view.current
    const apply = () => { image.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.scale})` }
    const fit = () => {
      const w = el.clientWidth, h = el.clientHeight
      if (!v.scale) {
        v.scale = Math.min(w / meta.width, h / meta.height)
        v.x = (w - meta.width * v.scale) / 2
        v.y = (h - meta.height * v.scale) / 2
      }
      const clamp = (val: number, size: number, imgSize: number) =>
        Math.max(size * 0.15 - imgSize * v.scale, Math.min(size * 0.85, val))
      v.x = clamp(v.x, w, meta.width)
      v.y = clamp(v.y, h, meta.height)
      apply()
    }
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    fit()

    const move = (from: Point, to: Point, factor: number) => {
      const fitScale = Math.min(el.clientWidth / meta.width, el.clientHeight / meta.height)
      const next = Math.max(fitScale * 0.9, Math.min(2.2, v.scale * factor))
      v.x = to.x + (v.x - from.x) * next / v.scale
      v.y = to.y + (v.y - from.y) * next / v.scale
      v.scale = next
      fit()
    }
    const tileAt = (p: Point) => {
      const col = Math.floor((p.x - v.x) / v.scale / meta.tileW)
      const row = Math.floor((p.y - v.y) / v.scale / meta.tileH)
      if (col < 0 || col >= meta.cols || row < 0 || row >= meta.rows) return null
      const tile = meta.tiles[row * meta.cols + col]
      return tile ? { tile, col, row } : null
    }
    const near = () => meta.tileW * v.scale >= 140

    const pointers = new Map<number, Point>()
    let start: Point | undefined
    const events = new AbortController()
    const { signal } = events
    const point = (e: PointerEvent | WheelEvent): Point => {
      const r = el.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    el.addEventListener("wheel", (e) => {
      e.preventDefault()
      const p = point(e)
      move(p, p, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.002)))
    }, { passive: false, signal })
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return
      el.setPointerCapture(e.pointerId)
      start = pointers.size ? undefined : point(e)
      pointers.set(e.pointerId, point(e))
    }, { signal })
    el.addEventListener("pointermove", (e) => {
      const p = point(e)
      if (!pointers.has(e.pointerId)) {
        // Hover label up close: name + item count of the tile under
        // the pointer, from the sidecar — nothing drawn per tile.
        const hit = near() ? tileAt(p) : null
        setLabel(hit ? { name: hit.tile[1], items: hit.tile[2], x: p.x, y: p.y } : null)
        return
      }
      const before = gesture(pointers)
      if (start && Math.hypot(p.x - start.x, p.y - start.y) > 5) start = undefined
      pointers.set(e.pointerId, p)
      const after = gesture(pointers)
      move(before, after, before.distance && after.distance ? after.distance / before.distance : 1)
    }, { signal })
    el.addEventListener("lostpointercapture", (e) => pointers.delete(e.pointerId), { signal })
    el.addEventListener("pointerup", (e) => {
      if (!pointers.delete(e.pointerId) || !start || demo || !near()) return
      const hit = tileAt(point(e))
      if (hit) location.assign("/s/" + encodeURIComponent(hit.tile[0]))
    }, { signal })
    return () => { events.abort(); observer.disconnect() }
  }, [meta, demo])

  return (
    <div className="relative h-[calc(100svh-80px)] min-h-[380px] w-full overflow-hidden">
      {meta ? (
        <img
          ref={img}
          src={demo ? "/snapshot-sample.jpg" : `/api/public-snapshot.jpg?v=${meta.generatedAt}`}
          alt="سفره‌های عمومی"
          draggable={false}
          className="absolute left-0 top-0 max-w-none origin-top-left touch-none select-none"
          style={{ width: meta.width, height: meta.height }}
        />
      ) : (
        <div className="absolute inset-x-6 top-1/2 -translate-y-1/2 text-center leading-8 text-[#fff2cf]">
          در حال چیدن سفره‌ها…
        </div>
      )}
      <div ref={box} className="absolute inset-0 cursor-grab touch-none active:cursor-grabbing" />
      {label && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl border border-[#efbf7c66] bg-[#170e19d9] px-3 py-1.5 text-center text-[#fff4d6]"
          style={{ left: label.x, top: label.y + 18 }}
        >
          <div className="text-sm font-bold">{label.name}</div>
          <div className="text-xs text-[#efbf7c]">{label.items.toLocaleString("fa")} چیدنی</div>
        </div>
      )}
    </div>
  )
}
