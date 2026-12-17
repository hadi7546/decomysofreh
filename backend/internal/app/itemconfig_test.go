package app

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func adminReq(method, path, body string) *http.Request {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	r.AddCookie(&http.Cookie{Name: adminCookie, Value: newAdminSession()})
	return r
}

func TestItemConfigDefaultsAndAdminEdit(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()

	// The three new items exist, are paid (placeholder tier prices)
	// and enabled by default.
	for kind, want := range map[string]struct {
		name  string
		price int64
	}{
		"beetroot":  {"لبو داغ", 50000},
		"teaglass":  {"چای کمرباریک", 75000},
		"tangerine": {"ظرف آجیل", 50000},
	} {
		e, ok := itemConfigOf(kind)
		if !ok || e.Name != want.name || !e.Enabled || !e.Paid || e.Price != want.price {
			t.Fatalf("new item %s wrong: %+v ok=%v", kind, e, ok)
		}
		if !itemPlaceable(kind) {
			t.Fatalf("new item %s must be placeable", kind)
		}
	}

	// Unauthenticated admin access is an empty 404.
	rec := httptest.NewRecorder()
	handleAdminItems(rec, httptest.NewRequest("GET", "/api/admin/items", nil))
	if rec.Code != 404 {
		t.Fatalf("unauth items list = %d, want 404", rec.Code)
	}

	// Rename + disable + reorder + reprice in one save.
	body := `{"items":[
		{"kind":"beetroot","name":"لبوی تازه","enabled":false,"order":0},
		{"kind":"watermelon","name":"قاچ هندونه","enabled":true,"order":1},
		{"kind":"chocolate","name":"قندون شکلات","enabled":true,"order":2,"price":61000},
		{"kind":"nope","name":"x","enabled":true,"order":3}
	]}`
	rec = httptest.NewRecorder()
	handleAdminItemsSave(rec, adminReq("POST", "/api/admin/items", body))
	if rec.Code != 200 {
		t.Fatalf("save = %d: %s", rec.Code, rec.Body.String())
	}
	cat := itemCatalog()
	if cat[0].Kind != "beetroot" || cat[0].Name != "لبوی تازه" || cat[0].Enabled {
		t.Fatalf("reorder/rename/disable not applied: %+v", cat[0])
	}
	if itemPlaceable("beetroot") {
		t.Fatal("disabled item must not be placeable for guests")
	}
	if paidItemPrices()["chocolate"] != 61000 {
		t.Fatalf("price edit not written through: %v", paidItemPrices())
	}
	// Renamed paid defaults; stored old names migrate.
	if e, _ := itemConfigOf("chocolate"); e.Name != "قندون شکلات" {
		t.Fatalf("chocolate name = %q", e.Name)
	}
	if e, _ := itemConfigOf("flowerpot"); e.Name != "گل و گلدون" {
		t.Fatalf("flowerpot name = %q", e.Name)
	}
	oldChoc, oldFlower := "قندون", "گل"
	saveItemConfigOverrides(map[string]itemConfigOverride{
		"chocolate": {Name: &oldChoc},
		"flowerpot": {Name: &oldFlower},
	})
	if e, _ := itemConfigOf("chocolate"); e.Name != "قندون شکلات" {
		t.Fatalf("stored old chocolate name not migrated: %q", e.Name)
	}
	if e, _ := itemConfigOf("flowerpot"); e.Name != "گل و گلدون" {
		t.Fatalf("stored old flowerpot name not migrated: %q", e.Name)
	}

	// Untouched kinds keep defaults.
	if e, _ := itemConfigOf("teaglass"); !e.Enabled || e.Name != "چای کمرباریک" {
		t.Fatalf("untouched kind changed: %+v", e)
	}

	// Blank name and bad price reject the whole update.
	for _, badBody := range []string{
		`{"items":[{"kind":"ajil","name":"  ","enabled":true,"order":0}]}`,
		`{"items":[{"kind":"chocolate","name":"قندون شکلات","enabled":true,"order":0,"price":0}]}`,
	} {
		rec = httptest.NewRecorder()
		handleAdminItemsSave(rec, adminReq("POST", "/api/admin/items", badBody))
		if rec.Code != 400 {
			t.Fatalf("bad save %s = %d, want 400", badBody, rec.Code)
		}
	}
	if e, _ := itemConfigOf("ajil"); e.Name != "آجیل" {
		t.Fatalf("rejected save leaked: %+v", e)
	}
}

func TestItemArtUploadAndReset(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()

	upload := func(kind, filename string, data []byte) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		mw := multipart.NewWriter(&buf)
		fw, _ := mw.CreateFormFile("art", filename)
		_, _ = fw.Write(data)
		_ = mw.Close()
		r := httptest.NewRequest("POST", "/api/admin/items/"+kind+"/art", &buf)
		r.Header.Set("Content-Type", mw.FormDataContentType())
		r.SetPathValue("kind", kind)
		r.AddCookie(&http.Cookie{Name: adminCookie, Value: newAdminSession()})
		rec := httptest.NewRecorder()
		handleAdminItemArt(rec, r)
		return rec
	}

	svg := []byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="20" fill="#b8232f"/></svg>`)
	rec := upload("beetroot", "beet.svg", svg)
	if rec.Code != 200 {
		t.Fatalf("art upload = %d: %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Items []itemConfigEntry `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	var rev string
	for _, e := range resp.Items {
		if e.Kind == "beetroot" {
			rev = e.ArtRev
		}
	}
	if rev == "" {
		t.Fatal("artRev missing after upload")
	}
	body, ct, ok := customItemArt("beetroot")
	if !ok || ct != "image/svg+xml" || !bytes.Equal(body, svg) {
		t.Fatalf("custom art not served: ok=%v ct=%s", ok, ct)
	}
	// Script-bearing SVG is refused.
	if rec := upload("beetroot", "x.svg", []byte(`<svg><script>alert(1)</script></svg>`)); rec.Code != 400 {
		t.Fatalf("script svg = %d, want 400", rec.Code)
	}
	// Reset restores built-in art.
	r := httptest.NewRequest("DELETE", "/api/admin/items/beetroot/art", nil)
	r.SetPathValue("kind", "beetroot")
	r.AddCookie(&http.Cookie{Name: adminCookie, Value: newAdminSession()})
	rec = httptest.NewRecorder()
	handleAdminItemArt(rec, r)
	if rec.Code != 200 {
		t.Fatalf("art reset = %d", rec.Code)
	}
	if _, _, ok := customItemArt("beetroot"); ok {
		t.Fatal("custom art still present after reset")
	}
	if e, _ := itemConfigOf("beetroot"); e.ArtRev != "" {
		t.Fatalf("artRev not cleared: %+v", e)
	}
}
