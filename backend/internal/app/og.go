package app

// GET /s/{id}/opengraph-image — per-sofreh share image, parity with
// src/app/(site)/s/[id]/opengraph-image.tsx (satori+sharp there):
// 1200x630 PNG, the sofreh's board (uploaded photo or carpet design)
// with the first page's gifts at their real positions beside
// «سفره‌ی یلدای {name}» and the gift count. Revalidated on every
// request (ETag over the card signature, which includes the name)
// so a rename reaches link previews immediately.
//
// Go has no satori, so the card is drawn directly: pre-rendered
// design WebPs (designs/, same files /api/design serves), item-art
// PNGs and the bundled Vazirmatn TTFs (assets/, copied from the Node
// repo) are embedded. Persian text is shaped by hand — Arabic
// presentation forms (which Vazirmatn carries) chosen by joining
// context, lam-alef ligatures merged, then bidi-reordered for
// left-to-right glyph drawing. DEVIATIONS from satori: no GPOS
// kerning/mark positioning beyond the font's own advances, word
// wrapping is greedy by spaces, and an over-wide title shrinks
// instead of overflowing. Rendered cards are cached in-process
// (120 entries, LRU) under the same signature Node used, so share
// crawlers never re-render an unchanged sofreh.

import (
	"bytes"
	"context"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"math"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	xdraw "golang.org/x/image/draw"
	"golang.org/x/image/font"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"
	_ "golang.org/x/image/webp" // decode design/upload WebPs
	"golang.org/x/text/unicode/bidi"
)

//go:embed assets/fonts/Vazirmatn-Regular.ttf assets/fonts/Vazirmatn-ExtraBold.ttf assets/fonts/GoogleSansFlex-400.ttf assets/fonts/GoogleSansFlex-800.ttf assets/fonts/InstrumentSerif-400.ttf assets/pomegranate.png assets/logo.png assets/itemart-png/*.png
var ogAssets embed.FS

const (
	ogW, ogH         = 1200, 630
	ogPanelW         = 360
	ogPanelH         = 480
	ogPanelX         = 64
	ogPanelY         = (ogH - ogPanelH) / 2
	ogTextRight      = ogW - 64 // text column right edge (656 wide)
	ogTextWidth      = 656
	ogGiftPx         = ogPanelW * 0.15    // gift is 15% of board width
	ogGiftImg        = ogGiftPx * 72 / 64 // ITEM_ART_BOX=72 units of art
	ogCardCacheMax   = 120
	ogCardCacheBytes = 32 << 20
)

var (
	ogBg      = color.RGBA{0x0d, 0x0a, 0x08, 0xff}
	ogInk     = color.RGBA{0xf6, 0xed, 0xdd, 0xff}
	ogMuted   = color.RGBA{0xcf, 0xbe, 0xa6, 0xff}
	ogGold    = color.RGBA{0xe7, 0xb4, 0x5a, 0xff}
	ogPanelBg = color.RGBA{0x2a, 0x0f, 0x12, 0xff}
	ogBorder  = color.RGBA{0xe7, 0xb4, 0x5a, 0x59} // rgba(231,180,90,.35)
	ogGlow    = color.RGBA{0xe7, 0xb4, 0x5a, 0x24} // rgba(231,180,90,.14)
)

// ── Fonts ──────────────────────────────────────────────────────────

var (
	ogFontsOnce                                                  sync.Once
	ogRegular, ogExtraBold, ogSansRegular, ogSansExtraBold, ogSerif *opentype.Font
	ogPomegranate                                                image.Image
	ogLogo                                                       image.Image
	ogBackground                                                 *image.RGBA
	ogGiftMu                                                     sync.Mutex
	ogGiftCache                                                  = map[string]image.Image{}
	ogBoardMu                                                    sync.Mutex
	ogBoardCache                                                 = map[string]image.Image{}
	ogBoardOrder                                                 []string
)

func ogLoadAssets() {
	ogFontsOnce.Do(func() {
		if b, err := ogAssets.ReadFile("assets/fonts/Vazirmatn-Regular.ttf"); err == nil {
			ogRegular, _ = opentype.Parse(b)
		}
		if b, err := ogAssets.ReadFile("assets/fonts/Vazirmatn-ExtraBold.ttf"); err == nil {
			ogExtraBold, _ = opentype.Parse(b)
		}
		if b, err := ogAssets.ReadFile("assets/fonts/GoogleSansFlex-400.ttf"); err == nil {
			ogSansRegular, _ = opentype.Parse(b)
		}
		if b, err := ogAssets.ReadFile("assets/fonts/GoogleSansFlex-800.ttf"); err == nil {
			ogSansExtraBold, _ = opentype.Parse(b)
		}
		if b, err := ogAssets.ReadFile("assets/fonts/InstrumentSerif-400.ttf"); err == nil {
			ogSerif, _ = opentype.Parse(b)
		}
		if b, err := ogAssets.ReadFile("assets/pomegranate.png"); err == nil {
			ogPomegranate, _, _ = image.Decode(bytes.NewReader(b))
		}
		if b, err := ogAssets.ReadFile("assets/logo.png"); err == nil {
			ogLogo, _, _ = image.Decode(bytes.NewReader(b))
		}
		ogBackground = renderOGBackground()
	})
}

func ogFace(f *opentype.Font, size float64) font.Face {
	if f == nil {
		return nil
	}
	face, err := opentype.NewFace(f, &opentype.FaceOptions{Size: size, DPI: 72, Hinting: font.HintingNone})
	if err != nil {
		return nil
	}
	return face
}

// renderOGBackground: #0d0a08 with the radial gold glow at 72%/38%.
func renderOGBackground() *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, ogW, ogH))
	cx, cy := 0.72*ogW, 0.38*ogH
	radius := 0.62 * math.Hypot(ogW, ogH) // CSS radial-gradient farthest-corner-ish
	for y := 0; y < ogH; y++ {
		for x := 0; x < ogW; x++ {
			d := math.Hypot(float64(x)-cx, float64(y)-cy) / radius
			a := 0.0
			if d < 1 {
				a = (1 - d) * float64(ogGlow.A) / 255
			}
			img.SetRGBA(x, y, color.RGBA{
				uint8(float64(ogBg.R) + (float64(ogGlow.R)-float64(ogBg.R))*a),
				uint8(float64(ogBg.G) + (float64(ogGlow.G)-float64(ogBg.G))*a),
				uint8(float64(ogBg.B) + (float64(ogGlow.B)-float64(ogBg.B))*a),
				0xff,
			})
		}
	}
	return img
}

// ── Arabic shaping + bidi ──────────────────────────────────────────

// Presentation forms in Vazirmatn, per base letter:
// {isolated, final, initial, medial}, 0 = form does not exist.
// A letter with initial/medial forms is dual-joining; isolated/final
// only is right-joining; isolated only (hamza) never joins.
var arabicForms = map[rune][4]rune{
	0x0621: {0xfe80, 0x0000, 0x0000, 0x0000},
	0x0622: {0xfe81, 0xfe82, 0x0000, 0x0000},
	0x0623: {0xfe83, 0xfe84, 0x0000, 0x0000},
	0x0624: {0xfe85, 0xfe86, 0x0000, 0x0000},
	0x0625: {0xfe87, 0xfe88, 0x0000, 0x0000},
	0x0626: {0xfe89, 0xfe8a, 0xfe8b, 0xfe8c},
	0x0627: {0xfe8d, 0xfe8e, 0x0000, 0x0000},
	0x0628: {0xfe8f, 0xfe90, 0xfe91, 0xfe92},
	0x0629: {0xfe93, 0xfe94, 0x0000, 0x0000},
	0x062a: {0xfe95, 0xfe96, 0xfe97, 0xfe98},
	0x062b: {0xfe99, 0xfe9a, 0xfe9b, 0xfe9c},
	0x062c: {0xfe9d, 0xfe9e, 0xfe9f, 0xfea0},
	0x062d: {0xfea1, 0xfea2, 0xfea3, 0xfea4},
	0x062e: {0xfea5, 0xfea6, 0xfea7, 0xfea8},
	0x062f: {0xfea9, 0xfeaa, 0x0000, 0x0000},
	0x0630: {0xfeab, 0xfeac, 0x0000, 0x0000},
	0x0631: {0xfead, 0xfeae, 0x0000, 0x0000},
	0x0632: {0xfeaf, 0xfeb0, 0x0000, 0x0000},
	0x0633: {0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4},
	0x0634: {0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8},
	0x0635: {0xfeb9, 0xfeba, 0xfebb, 0xfebc},
	0x0636: {0xfebd, 0xfebe, 0xfebf, 0xfec0},
	0x0637: {0xfec1, 0xfec2, 0xfec3, 0xfec4},
	0x0638: {0xfec5, 0xfec6, 0xfec7, 0xfec8},
	0x0639: {0xfec9, 0xfeca, 0xfecb, 0xfecc},
	0x063a: {0xfecd, 0xfece, 0xfecf, 0xfed0},
	0x0641: {0xfed1, 0xfed2, 0xfed3, 0xfed4},
	0x0642: {0xfed5, 0xfed6, 0xfed7, 0xfed8},
	0x0643: {0xfed9, 0xfeda, 0xfedb, 0xfedc},
	0x0644: {0xfedd, 0xfede, 0xfedf, 0xfee0},
	0x0645: {0xfee1, 0xfee2, 0xfee3, 0xfee4},
	0x0646: {0xfee5, 0xfee6, 0xfee7, 0xfee8},
	0x0647: {0xfee9, 0xfeea, 0xfeeb, 0xfeec},
	0x0648: {0xfeed, 0xfeee, 0x0000, 0x0000},
	0x0649: {0xfeef, 0xfef0, 0xfbe8, 0xfbe9},
	0x064a: {0xfef1, 0xfef2, 0xfef3, 0xfef4},
	0x0671: {0xfb50, 0xfb51, 0x0000, 0x0000},
	0x0679: {0xfb66, 0xfb67, 0xfb68, 0xfb69},
	0x067e: {0xfb56, 0xfb57, 0xfb58, 0xfb59},
	0x0686: {0xfb7a, 0xfb7b, 0xfb7c, 0xfb7d},
	0x0688: {0xfb88, 0xfb89, 0x0000, 0x0000},
	0x0691: {0xfb8c, 0xfb8d, 0x0000, 0x0000},
	0x0698: {0xfb8a, 0xfb8b, 0x0000, 0x0000},
	0x06a4: {0xfb6a, 0xfb6b, 0xfb6c, 0xfb6d},
	0x06a9: {0xfb8e, 0xfb8f, 0xfb90, 0xfb91},
	0x06ad: {0xfbd3, 0xfbd4, 0xfbd5, 0xfbd6},
	0x06af: {0xfb92, 0xfb93, 0xfb94, 0xfb95},
	0x06ba: {0xfb9e, 0xfb9f, 0x0000, 0x0000},
	0x06be: {0xfbaa, 0xfbab, 0xfbac, 0xfbad},
	0x06c0: {0x0000, 0xfba5, 0x0000, 0x0000},
	0x06c1: {0x0000, 0xfba7, 0xfba8, 0xfba9},
	0x06c6: {0xfbd9, 0xfbda, 0x0000, 0x0000},
	0x06c7: {0xfbd7, 0xfbd8, 0x0000, 0x0000},
	0x06c8: {0xfbdb, 0xfbdc, 0x0000, 0x0000},
	0x06c9: {0xfbe2, 0xfbe3, 0x0000, 0x0000},
	0x06cb: {0xfbde, 0xfbdf, 0x0000, 0x0000},
	0x06cc: {0xfbfc, 0xfbfd, 0xfbfe, 0xfbff},
	0x06d2: {0xfbae, 0xfbaf, 0x0000, 0x0000},
	0x06d3: {0xfbb0, 0xfbb1, 0x0000, 0x0000},
}

// lam + alef variants merge into the mandatory ligatures
// {isolated, final}.
var lamAlef = map[rune][2]rune{
	0x0622: {0xfef5, 0xfef6},
	0x0623: {0xfef7, 0xfef8},
	0x0625: {0xfef9, 0xfefa},
	0x0627: {0xfefb, 0xfefc},
}

func isArabicMark(r rune) bool {
	// Transparent for joining: harakat and friends.
	return (r >= 0x064b && r <= 0x065f) || r == 0x0670 ||
		(r >= 0x06d6 && r <= 0x06dc) || (r >= 0x06df && r <= 0x06e4) ||
		(r >= 0x06e7 && r <= 0x06e8) || (r >= 0x06ea && r <= 0x06ed)
}

// joiningClass: 2 dual-joining, 1 right-joining, 0 non-joining,
// -1 transparent (marks), ZWJ joins both sides, ZWNJ breaks.
func joiningClass(r rune) int {
	if isArabicMark(r) {
		return -1
	}
	if r == 0x200d { // ZWJ
		return 2
	}
	if r == 0x0640 { // tatweel
		return 2
	}
	if f, ok := arabicForms[r]; ok {
		if f[2] != 0 || f[3] != 0 {
			return 2
		}
		if f[1] != 0 {
			return 1
		}
		return 0
	}
	return 0
}

// shapeArabic rewrites logical-order text into presentation forms.
// Letters without forms in the font (rare Arabic-script codepoints)
// pass through unchanged; the font's own glyph for them, if any, is
// the isolated shape, matching a no-GSUB fallback.
func shapeArabic(s string) string {
	runes := []rune(s)
	// joinsPrev[i]: runes[i] connects to the previous letter;
	// joinsNext[i]: runes[i] connects to the next letter.
	joinsPrev := make([]bool, len(runes))
	joinsNext := make([]bool, len(runes))
	prev := -1 // last non-transparent index
	for i, r := range runes {
		if joiningClass(r) == -1 {
			continue
		}
		if prev >= 0 {
			// Connection happens when the previous letter reaches
			// forward (dual) and this one accepts from behind
			// (dual or right-joining).
			if joiningClass(runes[prev]) == 2 && joiningClass(r) >= 1 {
				joinsNext[prev] = true
				joinsPrev[i] = true
			}
		}
		prev = i
	}
	var b strings.Builder
	for i := 0; i < len(runes); i++ {
		r := runes[i]
		// Lam-alef ligature (marks between them would block it in
		// real shaping; names with harakat there are vanishingly
		// rare, and the unligatured forms still read correctly).
		if r == 0x0644 && i+1 < len(runes) {
			if lig, ok := lamAlef[runes[i+1]]; ok {
				if joinsPrev[i] {
					b.WriteRune(lig[1])
				} else {
					b.WriteRune(lig[0])
				}
				i++
				continue
			}
		}
		f, ok := arabicForms[r]
		if !ok {
			b.WriteRune(r)
			continue
		}
		var form rune
		switch {
		case joinsPrev[i] && joinsNext[i]:
			form = f[3]
		case joinsPrev[i]:
			form = f[1]
		case joinsNext[i]:
			form = f[2]
		default:
			form = f[0]
		}
		if form == 0 {
			form = f[0]
		}
		if form == 0 {
			form = r
		}
		b.WriteRune(form)
	}
	return b.String()
}

// visualOrder shapes, then bidi-reorders an RTL paragraph into the
// left-to-right glyph sequence a plain drawer needs: runs in reverse
// order, RTL runs reversed internally (brackets mirrored, marks kept
// with their base), LTR runs (Latin, digits) as-is.
func visualOrder(s string) string {
	shaped := shapeArabic(s)
	var p bidi.Paragraph
	if _, err := p.SetString(shaped, bidi.DefaultDirection(bidi.RightToLeft)); err != nil {
		return shaped
	}
	o, err := p.Order()
	if err != nil || o.NumRuns() == 0 {
		return shaped
	}
	var b strings.Builder
	for i := o.NumRuns() - 1; i >= 0; i-- {
		run := o.Run(i)
		if run.Direction() == bidi.RightToLeft {
			b.Write(bidi.AppendReverse(nil, []byte(run.String())))
		} else {
			b.WriteString(run.String())
		}
	}
	return b.String()
}

// faNumber: fa-IR digits with ٬ thousands separator (toLocaleString).
func faNumber(n int) string {
	s := strconv.Itoa(n)
	var parts []string
	for len(s) > 3 {
		parts = append([]string{s[len(s)-3:]}, parts...)
		s = s[:len(s)-3]
	}
	parts = append([]string{s}, parts...)
	joined := strings.Join(parts, "٬")
	return strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return '۰' + (r - '0')
		}
		return r
	}, joined)
}

// ── Text drawing ───────────────────────────────────────────────────

func textWidth(face font.Face, visual string) float64 {
	if face == nil {
		return 0
	}
	d := &font.Drawer{Face: face}
	return float64(d.MeasureString(visual)) / 64
}

// wrapText greedily wraps logical text by spaces to maxWidth px.
func wrapText(face font.Face, s string, maxWidth float64) []string {
	words := strings.Fields(s)
	if len(words) == 0 {
		return nil
	}
	var lines []string
	cur := words[0]
	for _, word := range words[1:] {
		if textWidth(face, visualOrder(cur+" "+word)) <= maxWidth {
			cur += " " + word
		} else {
			lines = append(lines, cur)
			cur = word
		}
	}
	return append(lines, cur)
}

// drawTextRight draws one logical line right-aligned at rightX,
// baseline at baseY.
func drawTextRight(dst *image.RGBA, face font.Face, s string, rightX, baseY float64, c color.Color) {
	if face == nil {
		return
	}
	visual := visualOrder(s)
	d := &font.Drawer{
		Dst:  dst,
		Src:  image.NewUniform(c),
		Face: face,
	}
	w := float64(d.MeasureString(visual)) / 64
	d.Dot = fixed.Point26_6{X: fixed.Int26_6((rightX - w) * 64), Y: fixed.Int26_6(baseY * 64)}
	d.DrawString(visual)
}

// ── Board + gifts ──────────────────────────────────────────────────

func ogGift(kind string) image.Image {
	if !itemKinds[kind] {
		return nil
	}
	ogGiftMu.Lock()
	defer ogGiftMu.Unlock()
	if img, ok := ogGiftCache[kind]; ok {
		return img
	}
	var img image.Image
	if b, err := ogAssets.ReadFile("assets/itemart-png/" + kind + ".png"); err == nil {
		img, _, _ = image.Decode(bytes.NewReader(b))
	}
	ogGiftCache[kind] = img
	return img
}

// ogBoard: the 360x480 board raster (photo cover-cropped, or the
// design's pre-rendered WebP), nil on any failure — the card then
// falls back to the pomegranate panel, like Node. Cached per
// design/photo, capped like Node's board cache (48 entries).
func ogBoard(sofreh *Sofreh) image.Image {
	key := "design:" + sofreh.Design
	if sofreh.Design == "upload" {
		if sofreh.Image == nil {
			return nil
		}
		key = "upload:" + *sofreh.Image
	}
	ogBoardMu.Lock()
	if img, ok := ogBoardCache[key]; ok {
		ogBoardMu.Unlock()
		return img
	}
	ogBoardMu.Unlock()

	img := renderOGBoard(sofreh)

	ogBoardMu.Lock()
	if _, ok := ogBoardCache[key]; !ok {
		for len(ogBoardCache) >= 48 && len(ogBoardOrder) > 0 {
			delete(ogBoardCache, ogBoardOrder[0])
			ogBoardOrder = ogBoardOrder[1:]
		}
		ogBoardCache[key] = img
		ogBoardOrder = append(ogBoardOrder, key)
	}
	ogBoardMu.Unlock()
	return img
}

func renderOGBoard(sofreh *Sofreh) image.Image {
	if sofreh.Design == "upload" {
		if sofreh.Image == nil || !uploadImageRe.MatchString(*sofreh.Image) {
			return nil
		}
		// S3-first, same read as the image route.
		body, ok := storedBytes("uploads/"+*sofreh.Image, filepath.Join(uploadDir(), *sofreh.Image))
		if !ok {
			return nil
		}
		cfg, _, err := image.DecodeConfig(bytes.NewReader(body))
		if err != nil || cfg.Width <= 0 || cfg.Height <= 0 ||
			int64(cfg.Width)*int64(cfg.Height) > maxUploadPixels {
			return nil
		}
		img, _, err := image.Decode(bytes.NewReader(body))
		if err != nil {
			return nil
		}
		return coverResize(img, ogPanelW, ogPanelH)
	}
	if !carpets[sofreh.Design] {
		return nil
	}
	body, err := designFS.ReadFile("designs/" + sofreh.Design + "-540.webp")
	if err != nil {
		return nil
	}
	img, _, err := image.Decode(bytes.NewReader(body))
	if err != nil {
		return nil
	}
	return coverResize(img, ogPanelW, ogPanelH)
}

type ogPlaced struct {
	kind string
	x, y float64
}

// placedItems: first-page gifts, kind+position only, reported
// excluded (db.ts placedItems).
func placedItems(sofrehID string) []ogPlaced {
	rows, err := sqldbRead.Query("SELECT kind, x, y FROM item WHERE sofreh_id = ? AND reported = 0 ORDER BY created_at", sofrehID)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var out []ogPlaced
	for rows.Next() {
		var p ogPlaced
		if err := rows.Scan(&p.kind, &p.x, &p.y); err == nil {
			out = append(out, p)
		}
	}
	return out
}

// ── Card composition ───────────────────────────────────────────────

func drawScaled(dst *image.RGBA, src image.Image, cx, cy, size float64) {
	if src == nil {
		return
	}
	half := size / 2
	rect := image.Rect(int(cx-half+0.5), int(cy-half+0.5), int(cx+half+0.5), int(cy+half+0.5))
	xdraw.CatmullRom.Scale(dst, rect, src, src.Bounds(), draw.Over, nil)
}

// roundedRectDist: signed distance to a rounded rect (negative inside).
func roundedRectDist(px, py, x0, y0, x1, y1, r float64) float64 {
	cx := math.Max(x0+r, math.Min(px, x1-r))
	cy := math.Max(y0+r, math.Min(py, y1-r))
	return math.Hypot(px-cx, py-cy) - r
}

func renderOGCard(sofreh *Sofreh, total int, placed []ogPlaced) []byte {
	ogLoadAssets()
	img := image.NewRGBA(image.Rect(0, 0, ogW, ogH))
	draw.Draw(img, img.Bounds(), ogBackground, image.Point{}, draw.Src)

	// Panel shadow (box-shadow 0 28px 50px -18px rgba(0,0,0,.85),
	// approximated with layered translucent rounded rects).
	for i := 12; i >= 1; i-- {
		grow := float64(i) * 2.2
		alpha := uint8(10)
		shadow := image.NewUniform(color.RGBA{0, 0, 0, alpha})
		rect := image.Rect(
			int(ogPanelX-grow), int(ogPanelY+28-grow),
			int(ogPanelX+ogPanelW+grow), int(ogPanelY+ogPanelH+28+grow))
		drawRounded(img, rect, 18+grow, shadow)
	}

	// Panel: board (or pomegranate fallback) + gifts, corner-masked.
	panel := image.NewRGBA(image.Rect(0, 0, ogPanelW, ogPanelH))
	draw.Draw(panel, panel.Bounds(), image.NewUniform(ogPanelBg), image.Point{}, draw.Src)
	if board := ogBoard(sofreh); board != nil {
		draw.Draw(panel, panel.Bounds(), board, board.Bounds().Min, draw.Src)
	} else {
		drawScaled(panel, ogPomegranate, ogPanelW/2, ogPanelH*0.42, 210)
	}
	for _, gift := range placed {
		if math.IsNaN(gift.x) || math.IsNaN(gift.y) || math.IsInf(gift.x, 0) || math.IsInf(gift.y, 0) {
			continue
		}
		drawScaled(panel, ogGift(gift.kind), gift.x*ogPanelW, gift.y*ogPanelH, ogGiftImg)
	}
	maskRounded(panel, 18)
	draw.Draw(img, image.Rect(ogPanelX, ogPanelY, ogPanelX+ogPanelW, ogPanelY+ogPanelH), panel, image.Point{}, draw.Over)
	// Border: 2px rgba(231,180,90,.35) around the rounded panel.
	for y := ogPanelY - 2; y < ogPanelY+ogPanelH+2; y++ {
		for x := ogPanelX - 2; x < ogPanelX+ogPanelW+2; x++ {
			d := roundedRectDist(float64(x)+0.5, float64(y)+0.5,
				ogPanelX, ogPanelY, ogPanelX+ogPanelW, ogPanelY+ogPanelH, 18)
			if d >= -2 && d < 0 {
				blendPixel(img, x, y, ogBorder)
			}
		}
	}

	// Text column.
	title := "سفره‌ی یلدای " + sofreh.Name
	line := "هنوز کسی چیزی نچیده. اولی تو باش."
	brand := "سفره‌مو بچین"
	if total > 0 {
		line = faNumber(total) + " نفر این سفره رو برای " + sofreh.Name + " چیدن"
	}
	if sofreh.Language == "en" {
		title = sofreh.Name + "'s Yalda sofreh"
		line = "No one has placed anything yet. Be the first."
		brand = "DecoMySofreh"
		if total > 0 {
			line = "Friends are setting this sofreh for " + sofreh.Name
		}
	}
	regular, extraBold, titleFont := ogRegular, ogExtraBold, ogExtraBold
	if sofreh.Language == "en" && ogSansRegular != nil && ogSansExtraBold != nil && ogSerif != nil {
		// English card: Instrument Serif title, Google Sans Flex elsewhere.
		regular, extraBold, titleFont = ogSansRegular, ogSansExtraBold, ogSerif
	}
	titleSize := 74.0
	switch n := utf16Len(title); {
	case n > 34:
		titleSize = 46
	case n > 26:
		titleSize = 54
	case n > 19:
		titleSize = 64
	}
	// Wrap; shrink an over-wide single word instead of overflowing.
	var titleFace font.Face
	var titleLines []string
	for {
		titleFace = ogFace(titleFont, titleSize)
		titleLines = wrapText(titleFace, title, ogTextWidth)
		wide := false
		for _, l := range titleLines {
			if textWidth(titleFace, visualOrder(l)) > ogTextWidth {
				wide = true
			}
		}
		if !wide || titleSize <= 30 {
			break
		}
		titleSize -= 4
	}
	lineFace := ogFace(regular, 34)
	lineLines := wrapText(lineFace, line, ogTextWidth)
	footerFace := ogFace(extraBold, 30)

	titleLH := titleSize * 1.35
	lineLH := 34 * 1.5
	contentH := 92 + 26 + float64(len(titleLines))*titleLH + 16 +
		float64(len(lineLines))*lineLH + 44 + 40
	y := (ogH - contentH) / 2

	drawScaled(img, ogLogo, ogTextRight-46, y+46, 92)
	y += 92 + 26
	for _, l := range titleLines {
		drawTextRight(img, titleFace, l, ogTextRight, y+titleSize*0.92, ogInk)
		y += titleLH
	}
	y += 16
	for _, l := range lineLines {
		drawTextRight(img, lineFace, l, ogTextRight, y+34*0.92, ogMuted)
		y += lineLH
	}
	y += 44
	// Footer: logo + «سفره‌مو بچین», RTL row (icon rightmost).
	drawScaled(img, ogLogo, ogTextRight-19, y+20, 38)
	drawTextRight(img, footerFace, brand, ogTextRight-38-10, y+30*0.92+5, ogGold)

	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return nil
	}
	return buf.Bytes()
}

func drawRounded(dst *image.RGBA, rect image.Rectangle, radius float64, src image.Image) {
	for y := rect.Min.Y; y < rect.Max.Y; y++ {
		for x := rect.Min.X; x < rect.Max.X; x++ {
			if x < 0 || y < 0 || x >= ogW || y >= ogH {
				continue
			}
			if roundedRectDist(float64(x)+0.5, float64(y)+0.5,
				float64(rect.Min.X), float64(rect.Min.Y),
				float64(rect.Max.X), float64(rect.Max.Y), radius) <= 0 {
				draw.Draw(dst, image.Rect(x, y, x+1, y+1), src, image.Point{}, draw.Over)
			}
		}
	}
}

func maskRounded(img *image.RGBA, radius float64) {
	b := img.Bounds()
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			d := roundedRectDist(float64(x)+0.5, float64(y)+0.5,
				float64(b.Min.X), float64(b.Min.Y),
				float64(b.Max.X), float64(b.Max.Y), radius)
			if d > 0 {
				img.SetRGBA(x, y, color.RGBA{})
			} else if d > -1 {
				c := img.RGBAAt(x, y)
				c.A = uint8(float64(c.A) * (1 + d))
				img.SetRGBA(x, y, c)
			}
		}
	}
}

func blendPixel(img *image.RGBA, x, y int, src color.RGBA) {
	if x < 0 || y < 0 || x >= ogW || y >= ogH {
		return
	}
	dst := img.RGBAAt(x, y)
	a := float64(src.A) / 255
	img.SetRGBA(x, y, color.RGBA{
		uint8(float64(src.R)*a + float64(dst.R)*(1-a)),
		uint8(float64(src.G)*a + float64(dst.G)*(1-a)),
		uint8(float64(src.B)*a + float64(dst.B)*(1-a)),
		0xff,
	})
}

// ── Card cache + handler ───────────────────────────────────────────

//go:embed assets/og.jpg
var ogFallbackJPEG []byte

type ogCall struct {
	done chan struct{}
	png  []byte
}

var (
	ogCacheMu   sync.Mutex
	ogCacheSize int
	// A single uploaded photo can decode to tens of MiB before resizing.
	ogRenderSlots = make(chan struct{}, 1)
	ogCache       = map[string][]byte{}
	ogCacheOrder  []string
	ogInflight    = map[string]*ogCall{}
)

func ogCard(ctx context.Context, signature string, render func() []byte) []byte {
	ogCacheMu.Lock()
	if png, ok := ogCache[signature]; ok {
		// Refresh recency so hot sofrehs survive eviction.
		for i, k := range ogCacheOrder {
			if k == signature {
				ogCacheOrder = append(append(ogCacheOrder[:i], ogCacheOrder[i+1:]...), signature)
				break
			}
		}
		ogCacheMu.Unlock()
		return png
	}
	if call, ok := ogInflight[signature]; ok {
		ogCacheMu.Unlock()
		select {
		case <-call.done:
			return call.png
		case <-ctx.Done():
			return nil
		}
	}
	call := &ogCall{done: make(chan struct{})}
	ogInflight[signature] = call
	ogCacheMu.Unlock()

	// Always wake followers, even when net/http recovers a render panic.
	defer func() {
		ogCacheMu.Lock()
		delete(ogInflight, signature)
		close(call.done)
		ogCacheMu.Unlock()
	}()
	timer := time.NewTimer(900 * time.Millisecond)
	defer timer.Stop()
	select {
	case ogRenderSlots <- struct{}{}:
		defer func() { <-ogRenderSlots }()
	case <-ctx.Done():
		return nil
	case <-timer.C:
		return nil
	}
	call.png = render()
	if call.png != nil && cap(call.png) <= ogCardCacheBytes {
		ogCacheMu.Lock()
		for len(ogCache) >= ogCardCacheMax || ogCacheSize+cap(call.png) > ogCardCacheBytes {
			old := ogCacheOrder[0]
			ogCacheSize -= cap(ogCache[old])
			delete(ogCache, old)
			ogCacheOrder = ogCacheOrder[1:]
		}
		ogCache[signature] = call.png
		ogCacheSize += cap(call.png)
		ogCacheOrder = append(ogCacheOrder, signature)
		ogCacheMu.Unlock()
	}
	return call.png
}

func handleOGImage(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	sofreh := getSofreh(id)
	if sofreh == nil {
		w.WriteHeader(404)
		return
	}
	total := countChainItems(id)
	// First physical page only, even when the shared link is a later page.
	var placed []ogPlaced
	if pages := sofrehPages(id); len(pages) > 0 {
		placed = placedItems(pages[0].ID)
	}
	imageName := ""
	if sofreh.Image != nil {
		imageName = *sofreh.Image
	}
	var sig strings.Builder
	fmt.Fprintf(&sig, "%s|%s|%s|%s|%s|%d|", id, sofreh.Name, sofreh.Design, imageName, sofreh.Language, total)
	for i, p := range placed {
		if i > 0 {
			sig.WriteByte(',')
		}
		fmt.Fprintf(&sig, "%s:%.3f:%.3f", p.kind, p.x, p.y)
	}
	sum := sha256.Sum256([]byte(sig.String()))
	etag := `"` + hex.EncodeToString(sum[:])[:16] + `"`
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "public, max-age=0, must-revalidate")
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(304)
		return
	}
	png := ogCard(r.Context(), string(sum[:]), func() []byte {
		return renderOGCard(sofreh, total, placed)
	})
	writeOGImage(w, png)
}

func writeOGImage(w http.ResponseWriter, png []byte) {
	if png == nil {
		w.Header().Del("ETag")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "image/jpeg")
		writeImage(w, ogFallbackJPEG)
		return
	}
	w.Header().Set("Content-Type", "image/png")
	writeImage(w, png)
}
