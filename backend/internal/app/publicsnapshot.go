package app

// Daily snapshot of the public page: instead of drawing ~1,000 carpet
// tiles (and their items) on every phone, the server renders ONE JPEG
// of all eligible public sofrehs — real carpet art + real item icons at
// their real positions — stores it in dataDir, and regenerates it at
// most once a day (Hadi: «یه عکس از همه سفره ها بگیریم و ذخیره کنیم
// همین فقط. مثلا روزی یه بار آپدیت کنیم»). The page then just pans and
// zooms that single image; a small JSON sidecar carries the grid
// geometry + tile names so a tap up close still opens the sofreh.
// Eligibility is exactly publicPageJSON's (opt-in + built-in design,
// no custom image), reused as the data source.

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/draw"
	"image/jpeg"
	"log"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"time"

	xdraw "golang.org/x/image/draw"
)

const (
	snapTileW = 96
	snapTileH = 128 // board aspect 3:4
	snapTTL   = 24 * time.Hour
)

type snapshotMeta struct {
	Cols        int      `json:"cols"`
	Rows        int      `json:"rows"`
	TileW       int      `json:"tileW"`
	TileH       int      `json:"tileH"`
	Width       int      `json:"width"`
	Height      int      `json:"height"`
	Count       int      `json:"count"`
	GeneratedAt int64    `json:"generatedAt"` // unix ms
	Tiles       [][3]any `json:"tiles"`       // id, name, items
}

func snapshotPaths() (jpg, meta string) {
	return filepath.Join(dataDir, "public-snapshot.jpg"),
		filepath.Join(dataDir, "public-snapshot.json")
}

var snapshotMu sync.Mutex // single-flight render

// scaledCopy returns src scaled to w×h (CatmullRom, like the OG card).
func scaledCopy(src image.Image, w, h int) *image.RGBA {
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	xdraw.CatmullRom.Scale(dst, dst.Bounds(), src, src.Bounds(), draw.Src, nil)
	return dst
}

// renderSnapshotImage composites tiles (publicPageTile tuples) into one
// image. Carpets and item icons are pre-scaled once, so the composite
// itself is plain blits.
func renderSnapshotImage(tiles []publicPageTile) (*image.RGBA, int, int) {
	n := len(tiles)
	cols := int(math.Ceil(math.Sqrt(float64(n) * snapTileH / snapTileW)))
	if cols < 1 {
		cols = 1
	}
	rows := (n + cols - 1) / cols
	img := image.NewRGBA(image.Rect(0, 0, cols*snapTileW, rows*snapTileH))

	carpets := map[string]*image.RGBA{}
	carpet := func(design string) *image.RGBA {
		if c, ok := carpets[design]; ok {
			return c
		}
		var c *image.RGBA
		if b, err := designFS.ReadFile("designs/" + design + "-240.webp"); err == nil {
			if src, _, err := image.Decode(bytes.NewReader(b)); err == nil {
				c = scaledCopy(src, snapTileW, snapTileH)
			}
		}
		carpets[design] = c
		return c
	}
	// Item art is 15% of board width, drawn in a 72/64 box (og.go).
	itemPx := int(math.Round(snapTileW * 0.15 * 72 / 64))
	icons := map[string]*image.RGBA{}
	icon := func(kind string) *image.RGBA {
		if c, ok := icons[kind]; ok {
			return c
		}
		var c *image.RGBA
		if src := ogGift(kind); src != nil {
			// ogGift art is not square for every kind; keep its aspect
			// inside the itemPx box, centered like drawScaled.
			b := src.Bounds()
			w, h := itemPx, itemPx*b.Dy()/b.Dx()
			if h > itemPx {
				h, w = itemPx, itemPx*b.Dx()/b.Dy()
			}
			c = image.NewRGBA(image.Rect(0, 0, itemPx, itemPx))
			xdraw.CatmullRom.Scale(c,
				image.Rect((itemPx-w)/2, (itemPx-h)/2, (itemPx+w)/2, (itemPx+h)/2),
				src, b, draw.Over, nil)
		}
		icons[kind] = c
		return c
	}

	for i, t := range tiles {
		x0, y0 := (i%cols)*snapTileW, (i/cols)*snapTileH
		design, _ := t[3].(string)
		if c := carpet(design); c != nil {
			draw.Draw(img, image.Rect(x0, y0, x0+snapTileW, y0+snapTileH), c, image.Point{}, draw.Src)
		}
		dotsB64, _ := t[4].(string)
		dots, err := base64.StdEncoding.DecodeString(dotsB64)
		if err != nil {
			continue
		}
		for j := 0; j+2 < len(dots); j += 3 {
			kind := ""
			if int(dots[j+2]) < len(publicItemKinds) {
				kind = publicItemKinds[dots[j+2]]
			}
			ic := icon(kind)
			if ic == nil {
				continue
			}
			cx := x0 + int(dots[j])*snapTileW/255
			cy := y0 + int(dots[j+1])*snapTileH/255
			draw.Draw(img, image.Rect(cx-itemPx/2, cy-itemPx/2, cx-itemPx/2+itemPx, cy-itemPx/2+itemPx),
				ic, image.Point{}, draw.Over)
		}
	}
	return img, cols, rows
}

// refreshPublicSnapshot renders and stores the snapshot if the stored
// one is older than snapTTL (or missing). Safe to call often; renders
// are single-flight and the daily check is a stat.
func refreshPublicSnapshot(force bool) error {
	jpgPath, metaPath := snapshotPaths()
	if !force {
		if st, err := os.Stat(jpgPath); err == nil && time.Since(st.ModTime()) < snapTTL {
			return nil
		}
	}
	if !snapshotMu.TryLock() {
		return nil // a render is already running; serve the stale file
	}
	defer snapshotMu.Unlock()
	if !force {
		if st, err := os.Stat(jpgPath); err == nil && time.Since(st.ModTime()) < snapTTL {
			return nil
		}
	}
	body, err := publicPageJSON()
	if err != nil {
		return err
	}
	var data publicPageData
	if err := json.Unmarshal(body, &data); err != nil {
		return err
	}
	// publicPageJSON tiles carry numbers as float64 after the round trip.
	tiles := make([]publicPageTile, len(data.Tiles))
	metaTiles := make([][3]any, len(data.Tiles))
	for i, t := range data.Tiles {
		tiles[i] = t
		items := 0
		if f, ok := t[2].(float64); ok {
			items = int(f)
		}
		metaTiles[i] = [3]any{t[0], t[1], items}
	}
	img, cols, rows := renderSnapshotImage(tiles)
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 65}); err != nil {
		return err
	}
	meta := snapshotMeta{
		Cols: cols, Rows: rows, TileW: snapTileW, TileH: snapTileH,
		Width: cols * snapTileW, Height: rows * snapTileH,
		Count: len(tiles), GeneratedAt: time.Now().UnixMilli(), Tiles: metaTiles,
	}
	metaBody, err := json.Marshal(meta)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return err
	}
	// Write both via temp+rename so readers never see a half file, and
	// the meta lands after the image it describes.
	for _, f := range []struct {
		path string
		body []byte
	}{{jpgPath, buf.Bytes()}, {metaPath, metaBody}} {
		tmp := f.path + ".tmp"
		if err := os.WriteFile(tmp, f.body, 0o644); err != nil {
			return err
		}
		if err := os.Rename(tmp, f.path); err != nil {
			return err
		}
	}
	log.Printf("public snapshot: %d sofrehs, %dx%d, %d KB", len(tiles), meta.Width, meta.Height, buf.Len()/1024)
	return nil
}

// startPublicSnapshotDaily renders once at startup if stale, then
// checks hourly and re-renders only when a day has passed.
func startPublicSnapshotDaily() {
	go func() {
		if err := refreshPublicSnapshot(false); err != nil {
			log.Printf("public snapshot: %v", err)
		}
		for range time.Tick(time.Hour) {
			if err := refreshPublicSnapshot(false); err != nil {
				log.Printf("public snapshot: %v", err)
			}
		}
	}()
}

func serveSnapshotFile(w http.ResponseWriter, r *http.Request, path, contentType string) {
	// First ever request renders synchronously; later ones serve the
	// stored file and refresh in the background when a day old.
	if _, err := os.Stat(path); err != nil {
		if err := refreshPublicSnapshot(false); err != nil {
			bad(w, "دریافت سفره‌ها ممکن نشد.", 500)
			return
		}
	} else {
		go func() { _ = refreshPublicSnapshot(false) }()
	}
	st, err := os.Stat(path)
	if err != nil {
		bad(w, "دریافت سفره‌ها ممکن نشد.", 500)
		return
	}
	etag := `"` + strconv.FormatInt(st.ModTime().Unix(), 10) + "-" + strconv.FormatInt(st.Size(), 10) + `"`
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400")
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	body, err := os.ReadFile(path)
	if err != nil {
		bad(w, "دریافت سفره‌ها ممکن نشد.", 500)
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Length", strconv.Itoa(len(body)))
	_, _ = w.Write(body)
}

func handlePublicSnapshot(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "public-snapshot", 120, 60000) {
		bad(w, "کمی بعد دوباره امتحان کن.", 429)
		return
	}
	jpgPath, _ := snapshotPaths()
	serveSnapshotFile(w, r, jpgPath, "image/jpeg")
}

func handlePublicSnapshotMeta(w http.ResponseWriter, r *http.Request) {
	if rateLimited(r, "public-snapshot", 120, 60000) {
		bad(w, "کمی بعد دوباره امتحان کن.", 429)
		return
	}
	_, metaPath := snapshotPaths()
	serveSnapshotFile(w, r, metaPath, "application/json")
}
