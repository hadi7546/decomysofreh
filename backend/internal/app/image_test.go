package app

import (
	"image"
	"image/color"
	"testing"
)

func TestCoverResizeCropsCenter(t *testing.T) {
	for _, wide := range []bool{false, true} {
		width, height := 4, 12
		if wide {
			width, height = height, width
		}
		src := image.NewRGBA(image.Rect(3, 5, 3+width, 5+height))
		center := color.RGBA{R: 220, A: 255}
		for y := range height {
			for x := range width {
				c := color.RGBA{B: 220, A: 255}
				if (wide && x >= 4 && x < 8) || (!wide && y >= 4 && y < 8) {
					c = center
				}
				src.SetRGBA(x+3, y+5, c)
			}
		}
		got := coverResize(src, 8, 8)
		if got.Bounds() != image.Rect(0, 0, 8, 8) {
			t.Fatalf("unexpected bounds %v", got.Bounds())
		}
		if got.At(0, 0) != center || got.At(7, 7) != center {
			t.Fatalf("expected center crop at both corners, got %v and %v", got.At(0, 0), got.At(7, 7))
		}
	}
}

func TestCoverResizeAllocation(t *testing.T) {
	for _, bounds := range []image.Rectangle{image.Rect(0, 0, 1200, 40), image.Rect(0, 0, 40, 1200)} {
		src := image.NewRGBA(bounds)
		result := testing.Benchmark(func(b *testing.B) {
			for range b.N {
				coverResize(src, 240, 320)
			}
		})
		if got := result.AllocedBytesPerOp(); got > 1_000_000 {
			t.Errorf("%v source allocated %d bytes per resize", bounds, got)
		}
	}
}

func BenchmarkCoverResizeWide(b *testing.B) {
	src := image.NewRGBA(image.Rect(0, 0, 1200, 40))
	b.ReportAllocs()
	b.ResetTimer()
	for range b.N {
		coverResize(src, 240, 320)
	}
}
