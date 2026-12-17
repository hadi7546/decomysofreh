package app

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// Admin-editable چیدنی catalog. Kind ids are stable forever (placed
// items, paid orders and gift links store them); the admin can rename,
// enable/disable, reorder, reprice paid kinds and replace artwork
// from the dashboard. Overrides live in settings.item_config as JSON,
// so changes reach the guest picker (via /mine) without a deploy.
// Paid prices keep their existing home (settings.paid_item_prices):
// the items page writes through to it, so the paid page and this page
// never disagree.

type itemConfigEntry struct {
	Kind    string `json:"kind"`
	Name    string `json:"name"`
	Enabled bool   `json:"enabled"`
	Order   int    `json:"order"`
	Paid    bool   `json:"paid,omitempty"`
	Price   int64  `json:"price,omitempty"`
	ArtRev  string `json:"artRev,omitempty"`
	// Daramet Plus product for this gift. Empty PlusURL means the
	// item is not sellable via Plus yet (donation flow only).
	PlusURL       string `json:"plusUrl,omitempty"`
	PlusProductID string `json:"plusProductId,omitempty"`
}

// Stored override per kind. Pointers distinguish "not overridden"
// from an explicit zero value.
type itemConfigOverride struct {
	Name          *string `json:"name,omitempty"`
	Enabled       *bool   `json:"enabled,omitempty"`
	Order         *int    `json:"order,omitempty"`
	ArtFile       string  `json:"artFile,omitempty"`
	ArtRev        string  `json:"artRev,omitempty"`
	PlusURL       *string `json:"plusUrl,omitempty"`
	PlusProductID *string `json:"plusProductId,omitempty"`
}

// Default catalog in picker order (catalog.ts ITEMS, same order).
var defaultItemCatalog = []struct {
	kind string
	name string
}{
	{"watermelon", "قاچ هندونه"},
	{"pomegranate", "انار"},
	{"ajil", "آجیل"},
	{"tangerine", "ظرف آجیل"},
	{"persimmon", "خرمالو"},
	{"beetroot", "لبو داغ"},
	{"candle", "شمع و شمعدون"},
	{"tea", "چای و سماور"},
	{"teaglass", "چای کمرباریک"},
	{"divan", "دیوان حافظ (فال)"},
	{"shirini", "شیرینی"},
	{"basloogh", "باسلوق"},
	{"masghati", "مسقطی"},
	{"pumpkin", "کدو حلوایی پخته"},
	{"termeh", "پارچه ترمه"},
	{"chocolate", "قندون شکلات"},
	{"pinecone", "انار طلایی"},
	{"flowerpot", "گل و گلدون"},
}

func itemConfigOverrides() map[string]itemConfigOverride {
	out := map[string]itemConfigOverride{}
	if raw := getSetting("item_config"); raw != nil {
		_ = json.Unmarshal([]byte(*raw), &out)
	}
	return out
}

func saveItemConfigOverrides(m map[string]itemConfigOverride) {
	encoded, _ := json.Marshal(m)
	setSetting("item_config", string(encoded))
}

// itemCatalog is the effective config, sorted for the picker.
func itemCatalog() []itemConfigEntry {
	overrides := itemConfigOverrides()
	prices := paidItemPrices()
	out := make([]itemConfigEntry, 0, len(defaultItemCatalog))
	for i, d := range defaultItemCatalog {
		e := itemConfigEntry{Kind: d.kind, Name: d.name, Enabled: true, Order: i}
		if price, paid := prices[d.kind]; paid {
			e.Paid = true
			e.Price = price
		}
		if ov, ok := overrides[d.kind]; ok {
			if ov.Name != nil && strings.TrimSpace(*ov.Name) != "" {
				e.Name = *ov.Name
			}
			if d.kind == "tangerine" && e.Name == "نارنگی" {
				e.Name = "ظرف آجیل"
			}
			if d.kind == "chocolate" && e.Name == "قندون" {
				e.Name = "قندون شکلات"
			}
			if d.kind == "flowerpot" && e.Name == "گل" {
				e.Name = "گل و گلدون"
			}
			if ov.Enabled != nil {
				e.Enabled = *ov.Enabled
			}
			if ov.Order != nil {
				e.Order = *ov.Order
			}
			e.ArtRev = ov.ArtRev
			if ov.PlusURL != nil {
				e.PlusURL = *ov.PlusURL
			}
			if ov.PlusProductID != nil {
				e.PlusProductID = *ov.PlusProductID
			}
		}
		out = append(out, e)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Order < out[j].Order })
	return out
}

func itemConfigOf(kind string) (itemConfigEntry, bool) {
	for _, e := range itemCatalog() {
		if e.Kind == kind {
			return e, true
		}
	}
	return itemConfigEntry{}, false
}

// itemPlaceable: known kind and not disabled by the admin. The admin
// session and admin-issued gift links bypass the disable (checked by
// the caller), so Hadi can still test a disabled item himself.
// itemConfigVersion fingerprints the effective catalog + prices so a
// long-open page can tell its picker is stale.
func itemConfigVersion() string {
	encoded, _ := json.Marshal(itemCatalog())
	sum := sha256.Sum256(encoded)
	return hex.EncodeToString(sum[:])[:16]
}

func itemPlaceable(kind string) bool {
	e, ok := itemConfigOf(kind)
	return ok && e.Enabled
}

func itemArtDir() string { return filepath.Join(dataDir, "itemart") }

// customItemArt returns the admin-uploaded artwork for a kind, if any.
func customItemArt(kind string) ([]byte, string, bool) {
	ov, ok := itemConfigOverrides()[kind]
	if !ok || ov.ArtFile == "" {
		return nil, "", false
	}
	// ArtFile is server-generated (kind + rev + ext); still refuse
	// anything that could escape the art dir.
	if filepath.Base(ov.ArtFile) != ov.ArtFile {
		return nil, "", false
	}
	body, err := os.ReadFile(filepath.Join(itemArtDir(), ov.ArtFile))
	if err != nil {
		return nil, "", false
	}
	ct := "image/svg+xml"
	if strings.HasSuffix(ov.ArtFile, ".png") {
		ct = "image/png"
	} else if strings.HasSuffix(ov.ArtFile, ".webp") {
		ct = "image/webp"
	}
	return body, ct, true
}

// ── Admin API ───────────────────────────────────────────────────────

// GET /api/admin/items — effective catalog for the dashboard.
func handleAdminItems(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	noStoreJSON(w, map[string]any{"items": itemCatalog()})
}

// POST /api/admin/items — {items:[{kind,name,enabled,order,price}]}
// saves the whole catalog in one go. Unknown kinds are ignored; a
// blank name or an invalid paid price rejects the whole update.
// Price writes go to paid_item_prices (the paid page's store).
func handleAdminItemsSave(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	b, ok := cappedJSONBody(w, r, 32000, "پیام خیلی بلنده.")
	if !ok {
		return
	}
	rawList, isList := jsField(b, "items").([]any)
	if !isList {
		bad(w, "درخواست نامعتبره.", 400)
		return
	}
	overrides := itemConfigOverrides()
	prices := paidItemPrices()
	pricesChanged := false
	for _, raw := range rawList {
		m, isMap := raw.(map[string]any)
		if !isMap {
			bad(w, "درخواست نامعتبره.", 400)
			return
		}
		kind, _ := m["kind"].(string)
		def, known := itemConfigOf(kind)
		if !known {
			continue
		}
		ov := overrides[kind]
		if v, present := m["name"]; present {
			name, isStr := v.(string)
			name = strings.TrimSpace(name)
			if !isStr || name == "" || utf16Len(name) > 60 {
				bad(w, "اسم چیدنی نمی‌تونه خالی باشه.", 400)
				return
			}
			ov.Name = &name
		}
		if v, present := m["enabled"]; present {
			enabled, isBool := v.(bool)
			if !isBool {
				bad(w, "درخواست نامعتبره.", 400)
				return
			}
			ov.Enabled = &enabled
		}
		if v, present := m["order"]; present {
			n, isNum := v.(float64)
			if !isNum || math.IsNaN(n) || math.Trunc(n) != n || n < 0 || n > 10000 {
				bad(w, "درخواست نامعتبره.", 400)
				return
			}
			order := int(n)
			ov.Order = &order
		}
		if v, present := m["price"]; present && def.Paid {
			n, isNum := v.(float64)
			if !isNum || math.IsNaN(n) || math.IsInf(n, 0) || math.Trunc(n) != n || n <= 0 || n > math.MaxInt32 {
				bad(w, "قیمت نامعتبره.", 400)
				return
			}
			if prices[kind] != int64(n) {
				prices[kind] = int64(n)
				pricesChanged = true
			}
		}
		if v, present := m["plusUrl"]; present && def.Paid {
			u, isStr := v.(string)
			u = strings.TrimSpace(u)
			if !isStr || !validPlusURL(u) {
				bad(w, "لینک دارمت پلاس نامعتبره.", 400)
				return
			}
			ov.PlusURL = &u
		}
		if v, present := m["plusProductId"]; present && def.Paid {
			pid, isStr := v.(string)
			pid = strings.TrimSpace(pid)
			if !isStr || utf16Len(pid) > 100 {
				bad(w, "شناسه محصول نامعتبره.", 400)
				return
			}
			ov.PlusProductID = &pid
		}
		overrides[kind] = ov
	}
	saveItemConfigOverrides(overrides)
	if pricesChanged {
		encoded, _ := json.Marshal(prices)
		setSetting("paid_item_prices", string(encoded))
	}
	noStoreJSON(w, map[string]any{"ok": true, "items": itemCatalog()})
}

// POST /api/admin/items/{kind}/art — multipart file field "art"
// replaces the artwork (SVG/PNG/WebP, max 512KB). DELETE on the same
// route restores the built-in art. The revision hash rides in the
// art URL (?v=custom-<rev>) so the year-long CDN cache is busted.
func handleAdminItemArt(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	kind := r.PathValue("kind")
	if _, known := itemConfigOf(kind); !known {
		bad(w, "این چیدنی پیدا نشد.", 404)
		return
	}
	overrides := itemConfigOverrides()
	ov := overrides[kind]
	if r.Method == http.MethodDelete {
		if ov.ArtFile != "" && filepath.Base(ov.ArtFile) == ov.ArtFile {
			_ = os.Remove(filepath.Join(itemArtDir(), ov.ArtFile))
		}
		ov.ArtFile = ""
		ov.ArtRev = ""
		overrides[kind] = ov
		saveItemConfigOverrides(overrides)
		noStoreJSON(w, map[string]any{"ok": true, "items": itemCatalog()})
		return
	}
	form, tooLarge, ok := readFormCapped(r, 512*1024+100_000)
	if !ok {
		if tooLarge {
			bad(w, "عکس باید کمتر از ۵۱۲ کیلوبایت باشه.", 413)
		} else {
			bad(w, "درخواست نامعتبره.", 400)
		}
		return
	}
	file := form.files["art"]
	if file == nil || len(file.data) == 0 {
		bad(w, "یه فایل هنر انتخاب کن.", 400)
		return
	}
	if len(file.data) > 512*1024 {
		bad(w, "عکس باید کمتر از ۵۱۲ کیلوبایت باشه.", 413)
		return
	}
	ext := ""
	switch {
	case bytes.HasPrefix(file.data, []byte{0x89, 'P', 'N', 'G'}):
		ext = ".png"
	case len(file.data) > 12 && string(file.data[:4]) == "RIFF" && string(file.data[8:12]) == "WEBP":
		ext = ".webp"
	default:
		// SVG: must actually look like one, and carry no script.
		head := strings.ToLower(string(file.data[:min(len(file.data), 4096)]))
		if !strings.Contains(head, "<svg") || strings.Contains(strings.ToLower(string(file.data)), "<script") {
			bad(w, "فقط SVG یا PNG یا WebP قبول می‌شه.", 400)
			return
		}
		ext = ".svg"
	}
	sum := sha256.Sum256(file.data)
	rev := hex.EncodeToString(sum[:])[:12]
	name := kind + "-" + rev + ext
	if err := os.MkdirAll(itemArtDir(), 0o755); err != nil {
		w.WriteHeader(500)
		return
	}
	if err := os.WriteFile(filepath.Join(itemArtDir(), name), file.data, 0o644); err != nil {
		w.WriteHeader(500)
		return
	}
	if ov.ArtFile != "" && ov.ArtFile != name && filepath.Base(ov.ArtFile) == ov.ArtFile {
		_ = os.Remove(filepath.Join(itemArtDir(), ov.ArtFile))
	}
	ov.ArtFile = name
	ov.ArtRev = rev
	overrides[kind] = ov
	saveItemConfigOverrides(overrides)
	noStoreJSON(w, map[string]any{"ok": true, "items": itemCatalog()})
}

// validPlusURL: empty (not sellable via Plus yet) or an https Daramet
// product link. Anything else is refused so the guest pay button can
// never be pointed at an arbitrary site from the dashboard.
func validPlusURL(u string) bool {
	if u == "" {
		return true
	}
	parsed, err := url.Parse(u)
	if err != nil || parsed.Scheme != "https" {
		return false
	}
	host := strings.ToLower(parsed.Hostname())
	return host == "daramet.com" || strings.HasSuffix(host, ".daramet.com")
}
