package app

import "math"

// Overlap management for guest placement (placement.ts). The owner never
// rearranges anything; a gift dropped on an occupied spot slides to the
// nearest free one instead of stacking or being rejected.
//
// Coordinates are normalized board fractions. The board is 3:4 and a gift
// is 15% of the board width (square art), so distances are measured in
// board-width units: dy is scaled by 4/3. Two centers closer than minGap
// count as overlapping; at 0.11 (vs the 0.15 gift width) slight touching
// is fine but real stacking is not.
const (
	minGap    = 0.11
	spotMin   = 0.04
	spotMax   = 0.96
	goldenAng = 2.399963
)

func clampSpot(v float64) float64 { return math.Min(spotMax, math.Max(spotMin, v)) }

func dist2(ax, ay, bx, by float64) float64 {
	dx := ax - bx
	dy := (ay - by) * (4.0 / 3.0)
	return dx*dx + dy*dy
}

// overlaps reports whether (x,y) is within minGap of any item (skipping
// excludeID when non-empty — the item being moved).
func overlaps(x, y float64, items []PublicItem, excludeID string) bool {
	for _, it := range items {
		if excludeID != "" && it.ID == excludeID {
			continue
		}
		if dist2(x, y, it.X, it.Y) < minGap*minGap {
			return true
		}
	}
	return false
}

// nearestFreeSpot: the clamped drop point itself when free; otherwise the
// nearest free spot found by a golden-angle spiral search around it
// (candidates in increasing radius, so the first free one is the nearest).
// Falls back to the clamped drop point (nudged=false) when the board has
// no free spot at all. Existing items never move.
func nearestFreeSpot(x, y float64, items []PublicItem, excludeID string) (float64, float64, bool) {
	cx := clampSpot(x)
	cy := clampSpot(y)
	if !overlaps(cx, cy, items, excludeID) {
		return cx, cy, false
	}
	// search in board-width units so the spiral is round on screen
	oy := cy * (4.0 / 3.0)
	for n := 1; n <= 6000; n++ {
		r := 0.012 * math.Sqrt(float64(n))
		a := float64(n) * goldenAng
		px := cx + r*math.Cos(a)
		py := (oy + r*math.Sin(a)) * (3.0 / 4.0)
		if px < spotMin || px > spotMax || py < spotMin || py > spotMax {
			continue
		}
		if !overlaps(px, py, items, excludeID) {
			return px, py, true
		}
	}
	return cx, cy, false
}
