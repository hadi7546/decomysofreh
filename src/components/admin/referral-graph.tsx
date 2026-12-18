"use client"

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { List, Maximize, Minus, Network, Plus, Search, X } from "lucide-react"

// List view code-splits out of the graph route bundle; loads on toggle.
const ReferralList = dynamic(() => import("@/components/admin/referral-list").then((m) => m.ReferralList), {
  loading: () => (
    <div className="grid min-h-64 place-items-center">
      <Spinner className="size-6 text-muted-foreground" />
    </div>
  ),
})
import { fa } from "@/lib/format"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { CARPETS, type CarpetKey } from "@/lib/catalog"
import type { ReferralNode } from "@/lib/types"
import { cn } from "@/lib/utils"
import { ReferralCodes } from "@/components/admin/referral-codes"

const jalali = (t: number) =>
  new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Tehran" }).format(t)

type Placed = ReferralNode & { x: number; y: number; depth: number; children: string[]; descendants: number }
type View = { x: number; y: number; k: number }

const DX = 58
const DY = 76

// Forest layout: each referral tree is laid out top-down (leaves get x slots,
// parents center over their children), trees are shelf-packed into rows by
// size, and direct sofrehs with no referrals cluster in a grid below.
function layout(nodes: ReferralNode[], chainsOnly: boolean) {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const parent = new Map<string, string>()
  const children = new Map<string, string[]>(nodes.map((n) => [n.id, []]))
  for (const n of nodes) {
    if (n.referrerId && n.referrerId !== n.id && byId.has(n.referrerId)) {
      parent.set(n.id, n.referrerId)
      children.get(n.referrerId)!.push(n.id)
    }
  }
  const inChain = (id: string) => parent.has(id) || children.get(id)!.length > 0
  const visible = nodes.filter((n) => !chainsOnly || inChain(n.id))
  const visibleIds = new Set(visible.map((n) => n.id))

  const depth = new Map<string, number>()
  const descendants = new Map<string, number>()
  const seen = new Set<string>()
  const walkDepth = (id: string, d: number) => {
    if (seen.has(id)) return
    seen.add(id)
    depth.set(id, d)
    let total = 0
    for (const c of children.get(id)!) {
      walkDepth(c, d + 1)
      total += 1 + (descendants.get(c) ?? 0)
    }
    descendants.set(id, total)
  }
  const roots = visible.filter((n) => !parent.has(n.id) && children.get(n.id)!.length > 0)
  for (const r of roots) walkDepth(r.id, 0)
  // anything unreachable (a cycle) becomes its own root so nothing vanishes
  for (const n of visible) if (!seen.has(n.id) && inChain(n.id)) walkDepth(n.id, 0)
  const treeRoots = visible.filter((n) => inChain(n.id) && (!parent.has(n.id) || !seen.has(parent.get(n.id)!)) && depth.get(n.id) === 0)
  const orphans = visible.filter((n) => !inChain(n.id))

  // lay out one tree in local coords, returns its size
  const local = new Map<string, { x: number; y: number }>()
  const treeSize = new Map<string, { w: number; h: number }>()
  for (const root of treeRoots) {
    let leaf = 0
    let maxDepth = 0
    const place = (id: string): number => {
      const d = depth.get(id) ?? 0
      maxDepth = Math.max(maxDepth, d)
      const kids = children.get(id)!.filter((c) => visibleIds.has(c))
      let x: number
      if (!kids.length) x = leaf++ * DX
      else {
        const xs = kids.map(place)
        x = (xs[0] + xs[xs.length - 1]) / 2
      }
      local.set(id, { x, y: d * DY })
      return x
    }
    place(root.id)
    treeSize.set(root.id, { w: Math.max(1, leaf) * DX, h: (maxDepth + 1) * DY })
  }

  const sorted = [...treeRoots].sort((a, b) => (descendants.get(b.id) ?? 0) - (descendants.get(a.id) ?? 0))
  const area = sorted.reduce((sum, r) => sum + treeSize.get(r.id)!.w * treeSize.get(r.id)!.h, 0)
  const rowWidth = Math.min(2600, Math.max(860, Math.sqrt(Math.max(area, 1)) * 1.7))

  const placed = new Map<string, Placed>()
  let cx = 0
  let cy = 0
  let rowH = 0
  const put = (n: ReferralNode, x: number, y: number) =>
    placed.set(n.id, { ...n, x, y, depth: depth.get(n.id) ?? 0, children: children.get(n.id)!, descendants: descendants.get(n.id) ?? 0 })
  for (const root of sorted) {
    const { w, h } = treeSize.get(root.id)!
    if (cx > 0 && cx + w > rowWidth) {
      cx = 0
      cy += rowH + 56
      rowH = 0
    }
    const stack = [root.id]
    const guard = new Set<string>()
    while (stack.length) {
      const id = stack.pop()!
      if (guard.has(id) || !visibleIds.has(id)) continue
      guard.add(id)
      const p = local.get(id)
      if (p) put(byId.get(id)!, cx + p.x, cy + p.y)
      stack.push(...children.get(id)!)
    }
    cx += w + 72
    rowH = Math.max(rowH, h)
  }
  const treesBottom = cy + rowH

  if (orphans.length) {
    const cols = Math.max(8, Math.floor(rowWidth / DX))
    const oy = treesBottom + (sorted.length ? 110 : 0)
    orphans.forEach((n, i) => put(n, (i % cols) * DX, oy + Math.floor(i / cols) * DY))
  }

  const width = Math.max(DX, ...[...placed.values()].map((p) => p.x + DX))
  const height = Math.max(DY, ...[...placed.values()].map((p) => p.y + DY))
  return { placed, parent, children, depth, descendants, width, height, orphanCount: orphans.length, treesBottom }
}

// Memoized node/edge layer: search typing, selection card and pan gestures
// must not re-render ~1,000 SVG nodes. Only layout, highlight, selection or
// the label zoom bucket re-render it.
const GraphLayer = memo(function GraphLayer({
  placedList,
  placed,
  parent,
  highlighted,
  selectedId,
  labelK,
  simplified,
  dragMoved,
  onSelect,
}: {
  placedList: Placed[]
  placed: Map<string, Placed>
  parent: Map<string, string>
  highlighted: Set<string> | null
  selectedId: string | null
  labelK: number
  simplified: boolean
  dragMoved: () => boolean
  onSelect: (id: string | null) => void
}) {
  // Overview level of detail: at ~15k chain nodes the detailed layer
  // is 60k+ SVG elements and opening the page froze. Simplified mode
  // draws every edge and node as a handful of <path> elements (no
  // per-node DOM, no labels, no click targets — the dots are a few
  // pixels at that zoom anyway). Zooming in culls to the viewport
  // and the detailed layer returns.
  const simplePaths = useMemo(() => {
    if (!simplified) return null
    const edges: string[] = []
    const edgesDim: string[] = []
    const fills = new Map<string, string[]>()
    for (const p of placedList) {
      const pid = parent.get(p.id)
      const par = pid ? placed.get(pid) : undefined
      const dim = !!highlighted && !highlighted.has(p.id)
      if (par) {
        const edgeDim = !!highlighted && !(highlighted.has(p.id) && highlighted.has(pid!))
        ;(edgeDim ? edgesDim : edges).push(`M${par.x} ${par.y}L${p.x} ${p.y}`)
      }
      const kids = p.children.length
      const r = 5 + Math.min(10, Math.sqrt(p.gifts) * 1.6) + Math.min(5, kids)
      const fill = kids >= 3 ? "var(--primary)" : p.depth === 0 ? "var(--muted-foreground)" : "var(--border)"
      const key = fill + (dim ? "|dim" : "")
      const arr = fills.get(key) ?? []
      arr.push(`M${p.x - r} ${p.y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`)
      fills.set(key, arr)
    }
    return { edges: edges.join(""), edgesDim: edgesDim.join(""), fills: [...fills.entries()] }
  }, [simplified, placedList, placed, parent, highlighted])
  if (simplePaths) {
    const sel = selectedId ? placed.get(selectedId) : undefined
    return (
      <>
        <path d={simplePaths.edgesDim} fill="none" stroke="var(--border)" strokeWidth={1.4 / labelK} />
        <path d={simplePaths.edges} fill="none" stroke="rgb(139 92 246 / 0.4)" strokeWidth={1.4 / labelK} />
        {simplePaths.fills.map(([key, parts]) => (
          <path key={key} d={parts.join("")} fill={key.split("|")[0]} opacity={key.endsWith("|dim") ? 0.25 : 1} />
        ))}
        {sel && <circle cx={sel.x} cy={sel.y} r={10 / labelK} fill="none" stroke="var(--foreground)" strokeWidth={2.4 / labelK} />}
      </>
    )
  }
  return (
    <>
      {placedList.map((p) => {
        const pid = parent.get(p.id)
        const par = pid ? placed.get(pid) : undefined
        if (!par) return null
        const dim = highlighted && !(highlighted.has(p.id) && highlighted.has(pid!))
        return (
          <path
            key={"e" + p.id}
            d={`M ${par.x} ${par.y} C ${par.x} ${par.y + DY / 2}, ${p.x} ${p.y - DY / 2}, ${p.x} ${p.y}`}
            fill="none"
            stroke={dim ? "var(--border)" : "rgb(139 92 246 / 0.4)"}
            strokeWidth={1.4 / labelK}
          />
        )
      })}
      {placedList.map((p) => {
        const kids = p.children.length
        const r = 5 + Math.min(10, Math.sqrt(p.gifts) * 1.6) + Math.min(5, kids)
        const dim = highlighted && !highlighted.has(p.id)
        const isSel = p.id === selectedId
        const showLabel = labelK > 0.5 || kids >= 3 || isSel || p.depth === 0
        return (
          <g
            key={p.id}
            transform={`translate(${p.x} ${p.y})`}
            opacity={dim ? 0.25 : 1}
            className="cursor-pointer"
            onClick={(e) => {
              e.stopPropagation()
              if (!dragMoved()) onSelect(isSel ? null : p.id)
            }}
          >
            <title>{`${p.name} · ${fa(p.gifts)} هدیه`}</title>
            <circle r={r + 7} fill="transparent" />
            <circle
              r={r}
              fill={kids >= 3 ? "var(--primary)" : p.depth === 0 ? "var(--muted-foreground)" : "var(--border)"}
              stroke={isSel ? "var(--foreground)" : "var(--background)"}
              strokeWidth={(isSel ? 2.4 : 1.2) / labelK}
            />
            {showLabel && (
              <text
                y={r + 13 / labelK}
                textAnchor="middle"
                fontSize={Math.min(30, 11.5 / labelK)}
                fill="var(--foreground)"
                style={{ paintOrder: "stroke", stroke: "var(--background)", strokeWidth: 3 / labelK }}
              >
                {p.name.length > 14 ? p.name.slice(0, 14) + "…" : p.name}
              </text>
            )}
          </g>
        )
      })}
    </>
  )
})

function ReferralGraph({ nodes }: { nodes: ReferralNode[] }) {
  const [chainsOnly, setChainsOnly] = useState(true)
  const [query, setQuery] = useState("")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // Pan/zoom live in a ref and are applied straight to the <g> transform:
  // setState per pointermove re-rendered ~1,000 SVG nodes and made dragging
  // lag. React state only tracks the zoom bucket that label/stroke sizing
  // depends on, synced when a gesture ends or the bucket changes.
  const viewRef = useRef<View>({ x: 0, y: 0, k: 1 })
  // State mirror of the view, synced at gesture end / fit / focus /
  // zoom-bucket changes (never per pointermove): viewport culling
  // and the simplified overview key off it.
  const [view, setViewState] = useState<View>({ x: 0, y: 0, k: 1 })
  const [labelK, setLabelKState] = useState(1)
  const labelKRef = useRef(1)
  const setLabelK = useCallback((k: number) => {
    labelKRef.current = k
    setLabelKState(k)
  }, [])
  const boxRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const gRef = useRef<SVGGElement>(null)
  const rafRef = useRef(0)

  const applyView = useCallback((syncLabels = false) => {
    cancelAnimationFrame(rafRef.current)
    rafRef.current = requestAnimationFrame(() => {
      const v = viewRef.current
      gRef.current?.setAttribute("transform", `translate(${v.x} ${v.y}) scale(${v.k})`)
    })
    if (syncLabels) {
      setLabelK(viewRef.current.k)
      setViewState({ ...viewRef.current })
    }
  }, [])
  const setView = useCallback(
    (fn: (v: View) => View) => {
      viewRef.current = fn(viewRef.current)
      applyView(true)
    },
    [applyView],
  )
  const wheelEnd = useRef(0)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const drag = useRef<{ moved: boolean; lastX: number; lastY: number; pinch: number } | null>(null)

  const dragMoved = useCallback(() => !!drag.current?.moved, [])
  const graph = useMemo(() => layout(nodes, chainsOnly), [nodes, chainsOnly])

  const fit = useCallback(() => {
    const box = boxRef.current
    if (!box || !graph) return
    const { width: bw, height: bh } = box.getBoundingClientRect()
    const k = Math.min(bw / (graph.width + 40), bh / (graph.height + 40), 1.1)
    setView(() => ({ k, x: (bw - graph.width * k) / 2, y: Math.max(12, (bh - graph.height * k) / 2) }))
  }, [graph, setView])

  useEffect(() => {
    fit()
  }, [fit])

  // wheel zoom needs a non-passive listener to keep the page from scrolling
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = svg.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      const v = viewRef.current
      const k = Math.min(2.5, Math.max(0.05, v.k * Math.exp(-e.deltaY * 0.0016)))
      viewRef.current = { k, x: mx - ((mx - v.x) / v.k) * k, y: my - ((my - v.y) / v.k) * k }
      applyView(Math.abs(k - labelKRef.current) / labelKRef.current > 0.35)
      window.clearTimeout(wheelEnd.current)
      wheelEnd.current = window.setTimeout(() => applyView(true), 160)
    }
    svg.addEventListener("wheel", onWheel, { passive: false })
    return () => svg.removeEventListener("wheel", onWheel)
  }, [nodes, applyView])

  const matches = useMemo(() => {
    const q = query.trim()
    if (!q) return []
    return nodes.filter((n) => n.name.includes(q)).slice(0, 8)
  }, [query, nodes])

  const [pendingFocus, setPendingFocus] = useState<string | null>(null)
  const focusNode = useCallback(
    (id: string) => {
      setSelectedId(id)
      if (graph && !graph.placed.has(id)) {
        // searched sofreh is outside the chains-only view: switch and focus after relayout
        setChainsOnly(false)
        setPendingFocus(id)
        return
      }
      const p = graph?.placed.get(id)
      const box = boxRef.current
      if (!p || !box) return
      const { width: bw, height: bh } = box.getBoundingClientRect()
      setView((v) => {
        const k = Math.max(v.k, 0.85)
        return { k, x: bw / 2 - p.x * k, y: bh / 2 - p.y * k }
      })
    },
    [graph],
  )

  useEffect(() => {
    if (pendingFocus && graph?.placed.has(pendingFocus)) {
      focusNode(pendingFocus)
      setPendingFocus(null)
    }
  }, [pendingFocus, graph, focusNode])

  // highlight the selected node's whole chain, dim the rest
  const highlighted = useMemo(() => {
    if (!selectedId || !graph) return null
    const set = new Set<string>([selectedId])
    let cur = graph.parent.get(selectedId)
    while (cur && !set.has(cur)) {
      set.add(cur)
      cur = graph.parent.get(cur)
    }
    const stack = [...(graph.children.get(selectedId) ?? [])]
    while (stack.length) {
      const id = stack.pop()!
      if (set.has(id)) continue
      set.add(id)
      stack.push(...(graph.children.get(id) ?? []))
    }
    return set
  }, [selectedId, graph])

  const selected = selectedId ? graph.placed.get(selectedId) : undefined
  const selectedParent = selectedId ? graph.parent.get(selectedId) : undefined
  const parentName = selectedParent ? nodes.find((n) => n.id === selectedParent)?.name : undefined
  const placedList = useMemo(() => [...graph.placed.values()], [graph])
  // Detailed SVG only for what is on screen (plus a margin so a pan
  // does not pop nodes in at the edges); beyond a few thousand
  // visible nodes the simplified path layer takes over.
  const renderList = useMemo(() => {
    if (placedList.length <= 3000) return placedList
    const bw = boxRef.current?.clientWidth ?? 1200
    const bh = boxRef.current?.clientHeight ?? 700
    const mx = bw / view.k
    const my = bh / view.k
    const x0 = -view.x / view.k - mx * 0.6
    const x1 = (-view.x + bw) / view.k + mx * 0.6
    const y0 = -view.y / view.k - my * 0.6
    const y1 = (-view.y + bh) / view.k + my * 0.6
    return placedList.filter((p) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1)
  }, [placedList, view])
  const simplified = renderList.length > 3000

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:min-w-52 sm:max-w-xs">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="جست‌وجوی اسم صاحب سفره" className="ps-9" />
          {matches.length > 0 && (
            <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border bg-popover shadow-lg">
              {matches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="flex w-full items-center justify-between px-3 py-2 text-start text-sm hover:bg-muted/60"
                  onClick={() => {
                    focusNode(m.id)
                    setQuery("")
                  }}
                >
                  <span className="font-bold">{m.name}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{fa(m.gifts)} هدیه</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex overflow-hidden rounded-xl border text-sm">
          {[
            { on: true, label: "فقط زنجیره‌ها" },
            { on: false, label: "همه" },
          ].map((o) => (
            <button
              key={o.label}
              type="button"
              aria-pressed={chainsOnly === o.on}
              onClick={() => setChainsOnly(o.on)}
              className={cn("px-3 py-2 transition-colors", chainsOnly === o.on ? "bg-gold/15 font-bold text-gold" : "text-muted-foreground hover:bg-muted/60")}
            >
              {o.label}
            </button>
          ))}
        </div>
        <div className="ms-auto flex gap-1">
          {[
            { icon: Plus, label: "بزرگ‌نمایی", fn: () => setView((v) => ({ ...v, k: Math.min(2.5, v.k * 1.3) })) },
            { icon: Minus, label: "کوچک‌نمایی", fn: () => setView((v) => ({ ...v, k: Math.max(0.05, v.k / 1.3) })) },
            { icon: Maximize, label: "جا دادن همه", fn: fit },
          ].map(({ icon: Icon, label, fn }) => (
            <button key={label} type="button" aria-label={label} onClick={fn} className="grid size-9 place-items-center rounded-xl border text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground">
              <Icon className="size-4" />
            </button>
          ))}
        </div>
      </div>

      <div ref={boxRef} className="relative h-[68dvh] min-h-96 overflow-hidden rounded-2xl border bg-card/60">
        <svg
          ref={svgRef}
          className="size-full cursor-grab touch-none active:cursor-grabbing"
          onPointerDown={(e) => {
            ;(e.target as Element).setPointerCapture?.(e.pointerId)
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
            drag.current = { moved: false, lastX: e.clientX, lastY: e.clientY, pinch: 0 }
          }}
          onPointerMove={(e) => {
            if (!pointers.current.has(e.pointerId) || !drag.current) return
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
            const pts = [...pointers.current.values()]
            if (pts.length === 2) {
              const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
              if (drag.current.pinch > 0) {
                const ratio = dist / drag.current.pinch
                const v = viewRef.current
                viewRef.current = { ...v, k: Math.min(2.5, Math.max(0.05, v.k * ratio)) }
                applyView()
              }
              drag.current.pinch = dist
              drag.current.moved = true
              return
            }
            const dx = e.clientX - drag.current.lastX
            const dy = e.clientY - drag.current.lastY
            if (Math.abs(dx) + Math.abs(dy) > 2) drag.current.moved = true
            drag.current.lastX = e.clientX
            drag.current.lastY = e.clientY
            if (drag.current.moved) {
              const v = viewRef.current
              viewRef.current = { ...v, x: v.x + dx, y: v.y + dy }
              applyView()
            }
          }}
          onPointerUp={(e) => {
            pointers.current.delete(e.pointerId)
            if (drag.current && !drag.current.moved && e.target === svgRef.current) setSelectedId(null)
            if (drag.current?.moved) {
              setLabelK(viewRef.current.k)
              setViewState({ ...viewRef.current })
            }
            drag.current = null
          }}
          onPointerCancel={(e) => {
            pointers.current.delete(e.pointerId)
            drag.current = null
          }}
        >
          <g ref={gRef} transform={`translate(${viewRef.current.x} ${viewRef.current.y}) scale(${viewRef.current.k})`}>
            <GraphLayer
              placedList={renderList}
              simplified={simplified}
              placed={graph.placed}
              parent={graph.parent}
              highlighted={highlighted}
              selectedId={selectedId}
              labelK={labelK}
              dragMoved={dragMoved}
              onSelect={setSelectedId}
            />
          </g>
        </svg>

        {placedList.length === 0 && (
          <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-muted-foreground">
            هنوز زنجیره‌ای نیست؛ وقتی کسی از سفرهٔ یکی دیگه سفره بندازه، اینجا دیده می‌شه.
          </p>
        )}

        {selected && (
          <div className="absolute bottom-3 start-3 z-10 w-64 max-w-[calc(100%-1.5rem)] rounded-2xl border bg-popover/95 p-4 shadow-xl backdrop-blur">
            <div className="flex items-start justify-between gap-2">
              <p className="font-extrabold">سفرهٔ {selected.name}</p>
              <button type="button" aria-label="بستن" onClick={() => setSelectedId(null)} className="text-muted-foreground hover:text-foreground">
                <X className="size-4" />
              </button>
            </div>
            <dl className="mt-2 space-y-1 text-xs leading-5 text-muted-foreground">
              <div className="flex justify-between"><dt>هدیه‌ها</dt><dd className="font-bold text-foreground tabular-nums">{fa(selected.gifts)}</dd></div>
              <div className="flex justify-between"><dt>سفرهٔ تازه از این</dt><dd className="font-bold text-foreground tabular-nums">{fa(selected.children.length)}</dd></div>
              <div className="flex justify-between"><dt>همهٔ زیرمجموعه</dt><dd className="font-bold text-foreground tabular-nums">{fa(selected.descendants)}</dd></div>
              <div className="flex justify-between"><dt>طرح</dt><dd className="font-bold text-foreground">{CARPETS[selected.design as CarpetKey] ?? selected.design}</dd></div>
              <div className="flex justify-between"><dt>ساخته‌شده</dt><dd className="font-bold text-foreground">{jalali(selected.createdAt)}</dd></div>
              <div className="flex justify-between"><dt>مرجع</dt><dd className="font-bold text-foreground">{parentName ? "سفرهٔ " + parentName : "مستقیم / نامعلوم"}</dd></div>
            </dl>
            <a href={`/s/${selected.id}`} target="_blank" rel="noreferrer" className="mt-3 block rounded-xl bg-primary px-3 py-2 text-center text-sm font-bold text-primary-foreground transition hover:brightness-110">
              باز کردن سفره
            </a>
          </div>
        )}

        <p className="pointer-events-none absolute bottom-3 end-3 rounded-full border bg-popover/80 px-2.5 py-1 text-[11px] text-muted-foreground tabular-nums backdrop-blur">
          {fa(placedList.length)} سفره{chainsOnly && graph.orphanCount === 0 ? "" : ""}
        </p>
      </div>
      <p className="px-1 text-xs leading-5 text-muted-foreground">
        هر دایره یه سفره‌ست و خط‌ها نشون می‌دن کی از سفرهٔ کی اومده؛ دایرهٔ بزرگ‌تر یعنی هدیهٔ بیشتر، طلایی یعنی مرجع پرمشتری. بکش تا بچرخی، با اسکرول یا دو انگشت زوم کن، روی هر سفره بزن تا جزئیاتش بیاد.
      </p>
    </div>
  )
}

let nodesCache: { at: number; nodes: ReferralNode[] } | null = null

export function ReferralsPage() {
  const [nodes, setNodes] = useState<ReferralNode[] | null>(() =>
    nodesCache && Date.now() - nodesCache.at < 300_000 ? nodesCache.nodes : null,
  )
  const [error, setError] = useState(false)
  const [view, setView] = useState<"graph" | "list">(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "list" ? "list" : "graph",
  )

  useEffect(() => {
    if (nodesCache && Date.now() - nodesCache.at < 300_000) return
    const ctl = new AbortController()
    fetch("/api/admin/referral-graph", { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((d) => {
        if (ctl.signal.aborted) return
        nodesCache = { at: Date.now(), nodes: d.nodes }
        setNodes(d.nodes)
      })
      .catch(() => { if (!ctl.signal.aborted) setError(true) })
    return () => ctl.abort()
  }, [])

  const pick = (v: "graph" | "list") => {
    setView(v)
    const url = new URL(window.location.href)
    if (v === "list") url.searchParams.set("view", "list")
    else url.searchParams.delete("view")
    window.history.replaceState(null, "", url)
  }

  const stats = useMemo(() => {
    if (!nodes) return null
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const kids = new Map<string, number>(nodes.map((n) => [n.id, 0]))
    let referred = 0
    for (const n of nodes) {
      if (n.referrerId && n.referrerId !== n.id && byId.has(n.referrerId)) {
        referred++
        kids.set(n.referrerId, kids.get(n.referrerId)! + 1)
      }
    }
    let hub: ReferralNode | null = null
    let hubKids = 0
    for (const n of nodes) {
      const k = kids.get(n.id)!
      if (k > hubKids) {
        hubKids = k
        hub = n
      }
    }
    // deepest chain, cycle-safe
    let deepest = 0
    for (const n of nodes) {
      let d = 0
      let cur: ReferralNode | undefined = n
      const guard = new Set<string>()
      while (cur?.referrerId && byId.has(cur.referrerId) && !guard.has(cur.id)) {
        guard.add(cur.id)
        cur = byId.get(cur.referrerId)
        d++
      }
      deepest = Math.max(deepest, d)
    }
    return { total: nodes.length, referred, pct: nodes.length ? Math.round((referred / nodes.length) * 100) : 0, deepest, hub, hubKids }
  }, [nodes])

  if (error || !nodes || !stats)
    return (
      <div className="space-y-4">
        <ReferralCodes />
        {error ? (
          <p className="text-sm text-muted-foreground">مرجع‌ها بارگذاری نشدن. صفحه رو تازه کن.</p>
        ) : (
          <div className="grid min-h-64 place-items-center">
            <Spinner className="size-6 text-muted-foreground" />
          </div>
        )}
      </div>
    )

  return (
    <div className="space-y-4">
      <ReferralCodes />
      <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 lg:grid-cols-4">
        {[
          { label: "همهٔ سفره‌ها", value: fa(stats.total) },
          { label: "از سفرهٔ دیگه اومدن", value: `${fa(stats.referred)} (${fa(stats.pct)}٪)` },
          { label: "عمیق‌ترین زنجیره", value: fa(stats.deepest + 1) + " سفره" },
          { label: "پرمشتری‌ترین مرجع", value: stats.hub ? `${stats.hub.name} · ${fa(stats.hubKids)}` : "—" },
        ].map((s) => (
          <div key={s.label} className="rounded-2xl border bg-card px-4 py-3">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className="mt-1 truncate text-lg font-extrabold tabular-nums">{s.value}</p>
          </div>
        ))}
      </div>

      <div className="flex overflow-hidden rounded-xl border text-sm w-fit">
        {(
          [
            { key: "graph", label: "گراف", icon: Network },
            { key: "list", label: "لیست", icon: List },
          ] as const
        ).map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            onClick={() => pick(key)}
            className={cn("flex items-center gap-1.5 px-4 py-2 transition-colors", view === key ? "bg-gold/15 font-bold text-gold" : "text-muted-foreground hover:bg-muted/60")}
          >
            <Icon className="size-4" />
            {label}
          </button>
        ))}
      </div>

      {view === "graph" ? <ReferralGraph nodes={nodes} /> : <ReferralList nodes={nodes} />}
    </div>
  )
}
