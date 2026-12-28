package app

import (
	"bytes"
	"encoding/binary"
	"errors"
	"image"
	"image/draw"
	"image/jpeg"
	_ "image/png"
	"os"
	"path/filepath"
	"sync"

	"github.com/HugoSmits86/nativewebp"
	xdraw "golang.org/x/image/draw"
)

// Upload rejection classes, mapped to distinct Persian strings by the
// create handler (sharp's "pixel limit" error vs everything else).
var (
	errBadImage      = errors.New("bad image format")
	errTooManyPixels = errors.New("image pixel limit")
	maxUploadPixels  = int64(8_000_000)
)

// processUpload mirrors the sharp pipeline in src/app/api/sofreh/route.ts:
// metadata format must be jpeg/png/webp, width×height capped at 8MP
// (limitInputPixels — checked from the header BEFORE decoding pixels, so
// a decompression bomb never allocates), then decode, auto-orient (EXIF),
// resize to 900x1200 cover, encode WebP.
// DEVIATION: nativewebp encodes VP8L *lossless* only (no q80 lossy), so the
// output is a valid WebP at the right size but larger than sharp's. AVIF/HEIF
// inputs cannot be decoded by Go's stdlib here and are rejected (Node/sharp
// metadata would also reject them: FORMATS is jpeg/png/webp only).
// EXIF/GPS is dropped because we re-encode from pixels.
func processUpload(data []byte) (string, error) {
	cfg, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return "", errBadImage
	}
	switch format {
	case "jpeg", "png", "webp":
	default:
		return "", errBadImage
	}
	if cfg.Width <= 0 || cfg.Height <= 0 ||
		int64(cfg.Width)*int64(cfg.Height) > maxUploadPixels {
		return "", errTooManyPixels
	}
	img, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return "", errBadImage
	}
	if format == "jpeg" {
		if o := jpegOrientation(data); o != 1 {
			img = applyOrientation(img, o)
		}
	}
	img = coverResize(img, 900, 1200)
	name := newHex(16) + ".webp"
	var buf bytes.Buffer
	if err := nativewebp.Encode(&buf, img, &nativewebp.Options{CompressionLevel: nativewebp.BestCompression}); err != nil {
		return "", err
	}
	if err := os.MkdirAll(uploadDir(), 0o755); err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(uploadDir(), name), buf.Bytes(), 0o644); err != nil {
		return "", err
	}
	return name, nil
}

// coverResize scales the centered source crop needed to cover w×h.
func coverResize(src image.Image, w, h int) image.Image {
	crop := src.Bounds()
	sw, sh := crop.Dx(), crop.Dy()
	sourceWidthAtTargetHeight := int64(sw) * int64(h)
	sourceHeightAtTargetWidth := int64(sh) * int64(w)
	switch {
	case sourceWidthAtTargetHeight > sourceHeightAtTargetWidth:
		width := max(1, int((sourceHeightAtTargetWidth+int64(h)/2)/int64(h)))
		crop.Min.X += (sw - width) / 2
		crop.Max.X = crop.Min.X + width
	case sourceWidthAtTargetHeight < sourceHeightAtTargetWidth:
		height := max(1, int((sourceWidthAtTargetHeight+int64(w)/2)/int64(w)))
		crop.Min.Y += (sh - height) / 2
		crop.Max.Y = crop.Min.Y + height
	}
	out := image.NewRGBA(image.Rect(0, 0, w, h))
	xdraw.CatmullRom.Scale(out, out.Bounds(), src, crop, draw.Src, nil)
	return out
}

// jpegOrientation parses the EXIF orientation tag (0x0112) from a JPEG's
// APP1 segment. Returns 1 when absent/unparseable.
func jpegOrientation(data []byte) int {
	if len(data) < 4 || data[0] != 0xFF || data[1] != 0xD8 {
		return 1
	}
	pos := 2
	for pos+4 <= len(data) {
		if data[pos] != 0xFF {
			return 1
		}
		marker := data[pos+1]
		segLen := int(data[pos+2])<<8 | int(data[pos+3])
		if segLen < 2 || pos+2+segLen > len(data) {
			return 1
		}
		if marker == 0xE1 && segLen >= 8 && string(data[pos+4:pos+10]) == "Exif\x00\x00" {
			return exifOrientation(data[pos+10 : pos+2+segLen])
		}
		if marker == 0xDA {
			return 1
		}
		pos += 2 + segLen
	}
	return 1
}

func exifOrientation(tiff []byte) int {
	if len(tiff) < 8 {
		return 1
	}
	var order binary.ByteOrder
	switch string(tiff[:2]) {
	case "II":
		order = binary.LittleEndian
	case "MM":
		order = binary.BigEndian
	default:
		return 1
	}
	if order.Uint16(tiff[2:4]) != 42 {
		return 1
	}
	ifdOff := int(order.Uint32(tiff[4:8]))
	if ifdOff+2 > len(tiff) {
		return 1
	}
	n := int(order.Uint16(tiff[ifdOff : ifdOff+2]))
	for i := 0; i < n; i++ {
		e := ifdOff + 2 + i*12
		if e+12 > len(tiff) {
			return 1
		}
		if order.Uint16(tiff[e:e+2]) == 0x0112 {
			v := order.Uint16(tiff[e+8 : e+10])
			if v >= 1 && v <= 8 {
				return int(v)
			}
			return 1
		}
	}
	return 1
}

// applyOrientation mirrors sharp's .rotate() for the EXIF orientation values.
func applyOrientation(src image.Image, o int) image.Image {
	switch o {
	case 2:
		return flipH(src)
	case 3:
		return rotate180(src)
	case 4:
		return flipV(src)
	case 5:
		return flipH(rotate270(src))
	case 6:
		return rotate90(src)
	case 7:
		return flipH(rotate90(src))
	case 8:
		return rotate270(src)
	default:
		return src
	}
}

func toRGBA(src image.Image) *image.RGBA {
	if r, ok := src.(*image.RGBA); ok {
		return r
	}
	b := src.Bounds()
	out := image.NewRGBA(b)
	draw.Draw(out, b, src, b.Min, draw.Src)
	return out
}

func flipH(src image.Image) image.Image {
	s := toRGBA(src)
	b := s.Bounds()
	out := image.NewRGBA(b)
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			out.Set(b.Max.X-1-(x-b.Min.X), y, s.At(x, y))
		}
	}
	return out
}

func flipV(src image.Image) image.Image {
	s := toRGBA(src)
	b := s.Bounds()
	out := image.NewRGBA(b)
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			out.Set(x, b.Max.Y-1-(y-b.Min.Y), s.At(x, y))
		}
	}
	return out
}

func rotate90(src image.Image) image.Image { // 90 deg clockwise
	s := toRGBA(src)
	b := s.Bounds()
	w, h := b.Dx(), b.Dy()
	out := image.NewRGBA(image.Rect(0, 0, h, w))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			out.Set(h-1-y, x, s.At(b.Min.X+x, b.Min.Y+y))
		}
	}
	return out
}

func rotate180(src image.Image) image.Image {
	s := toRGBA(src)
	b := s.Bounds()
	w, h := b.Dx(), b.Dy()
	out := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			out.Set(w-1-x, h-1-y, s.At(b.Min.X+x, b.Min.Y+y))
		}
	}
	return out
}

func rotate270(src image.Image) image.Image { // 270 deg clockwise (= 90 CCW)
	s := toRGBA(src)
	b := s.Bounds()
	w, h := b.Dx(), b.Dy()
	out := image.NewRGBA(image.Rect(0, 0, h, w))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			out.Set(y, w-1-x, s.At(b.Min.X+x, b.Min.Y+y))
		}
	}
	return out
}

// sofrehThumb renders (and caches, bounded) a 240x320 JPEG thumbnail of
// an uploaded sofreh photo for the admin gallery.
var thumbCache = struct {
	sync.Mutex
	m map[string][]byte
}{m: map[string][]byte{}}

func sofrehThumb(name string, body []byte) ([]byte, bool) {
	thumbCache.Lock()
	if hit, ok := thumbCache.m[name]; ok {
		thumbCache.Unlock()
		return hit, true
	}
	thumbCache.Unlock()
	img, _, err := image.Decode(bytes.NewReader(body))
	if err != nil {
		return nil, false
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, coverResize(img, 240, 320), &jpeg.Options{Quality: 72}); err != nil {
		return nil, false
	}
	thumbCache.Lock()
	if len(thumbCache.m) >= 300 {
		thumbCache.m = map[string][]byte{}
	}
	thumbCache.m[name] = buf.Bytes()
	thumbCache.Unlock()
	return buf.Bytes(), true
}
