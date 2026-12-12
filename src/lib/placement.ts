// Overlap management for guest placement, shared by the browser (immediate
// visual nudge) and the server (authoritative re-check on POST/PATCH, which
// closes the simultaneous-placement race). The owner never rearranges
// anything; a gift dropped on an occupied spot slides to the nearest free
// one instead of stacking or being rejected.
//
// Coordinates are normalized board fractions. The board is 3:4 and a gift
// is 15% of the board width (square art), so distances are measured in
// board-width units: dy is scaled by 4/3. Two centers closer than MIN_GAP
// count as overlapping; at 0.11 (vs the 0.15 gift width) slight touching
// is fine but real stacking is not.
export const MIN_GAP = 0.11

const MIN = 0.04
const MAX = 0.96
const clamp = (v: number) => Math.min(MAX, Math.max(MIN, v))

export type Spot = { x: number; y: number }
type PlacedSpot = Spot & { id?: string }

const dist2 = (ax: number, ay: number, bx: number, by: number) => {
  const dx = ax - bx
  const dy = (ay - by) * (4 / 3)
  return dx * dx + dy * dy
}

export function overlaps(x: number, y: number, items: PlacedSpot[], excludeId?: string | null) {
  return items.some((it) => (excludeId == null || it.id !== excludeId) && dist2(x, y, it.x, it.y) < MIN_GAP * MIN_GAP)
}

// The drop point itself when free; otherwise the nearest free spot found by
// a golden-angle spiral search around it (candidates in increasing radius,
// so the first free one is the nearest). Falls back to the drop point when
// the board has no free spot at all. Existing items never move.
export function nearestFreeSpot(x: number, y: number, items: PlacedSpot[], excludeId?: string | null): Spot & { nudged: boolean } {
  const cx = clamp(x)
  const cy = clamp(y)
  if (!overlaps(cx, cy, items, excludeId)) return { x: cx, y: cy, nudged: false }
  // search in board-width units so the spiral is round on screen
  const oy = cy * (4 / 3)
  for (let n = 1; n <= 6000; n++) {
    const r = 0.012 * Math.sqrt(n)
    const a = n * 2.399963 // golden angle
    const px = cx + r * Math.cos(a)
    const py = (oy + r * Math.sin(a)) * (3 / 4)
    if (px < MIN || px > MAX || py < MIN || py > MAX) continue
    if (!overlaps(px, py, items, excludeId)) return { x: px, y: py, nudged: true }
  }
  return { x: cx, y: cy, nudged: false }
}
