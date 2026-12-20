package app

import (
	"bytes"
	"encoding/base64"
	"image/jpeg"
	"math/rand"
	"os"
	"testing"
	"time"
)

func TestRenderSnapshotImage(t *testing.T) {
	designs := []string{"toranj", "kashan", "qashqai", "termeh", "gelim", "lori", "balochi", "golvani"}
	rng := rand.New(rand.NewSource(1403))
	tiles := make([]publicPageTile, 1010)
	for i := range tiles {
		dots := make([]byte, 35*3)
		for j := 0; j < len(dots); j += 3 {
			dots[j] = byte(20 + rng.Intn(215))
			dots[j+1] = byte(20 + rng.Intn(215))
			dots[j+2] = byte(rng.Intn(len(publicItemKinds)))
		}
		tiles[i] = publicPageTile{"id", "name", float64(35), designs[rng.Intn(len(designs))],
			base64.StdEncoding.EncodeToString(dots)}
	}
	start := time.Now()
	img, cols, rows := renderSnapshotImage(tiles)
	renderMs := time.Since(start).Milliseconds()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 65}); err != nil {
		t.Fatal(err)
	}
	if out := os.Getenv("SNAPSHOT_OUT"); out != "" { _ = os.WriteFile(out, buf.Bytes(), 0o644) }
	t.Logf("1010 tiles: %dx%d grid, %dx%d px, jpeg %d KB, render %d ms",
		cols, rows, img.Bounds().Dx(), img.Bounds().Dy(), buf.Len()/1024, renderMs)
	if cols*rows < len(tiles) {
		t.Fatalf("grid %dx%d too small", cols, rows)
	}
}
