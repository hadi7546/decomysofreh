package app

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRenameHandlerChainSession(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	_, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, pub_key) VALUES ('p0','s','h','قدیمی','toranj',1,'p0',0,'pk'),('p1','s','h','قدیمی','toranj',2,'p0',1,'pk')")
	if err != nil {
		t.Fatal(err)
	}
	token := newSession("p0")
	req := httptest.NewRequest("POST", "/api/sofreh/p1/owner/rename", strings.NewReader(`{"name":"جدید"}`))
	req.SetPathValue("id", "p1")
	req.AddCookie(&http.Cookie{Name: ownerCookie, Value: token})
	rec := httptest.NewRecorder()
	handleOwnerRename(rec, req)
	t.Logf("status=%d body=%s", rec.Code, rec.Body.String())
	var name string
	_ = sqldb.QueryRow("SELECT name FROM sofreh WHERE id='p0'").Scan(&name)
	t.Logf("db name=%s", name)
	if rec.Code != 200 || name != "جدید" {
		t.Fatalf("rename failed")
	}
}

func TestMetaAndOGFreshAfterRename(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, pub_key) VALUES ('p0','s','h','قدیمی','toranj',1,'p0',0,'pk')"); err != nil {
		t.Fatal(err)
	}
	meta := func() *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", "/api/sofreh/p0/meta", nil)
		req.SetPathValue("id", "p0")
		rec := httptest.NewRecorder()
		handleSofrehMeta(rec, req)
		return rec
	}
	if rec := meta(); rec.Code != 200 || rec.Header().Get("Cache-Control") != "no-store" || !strings.Contains(rec.Body.String(), "قدیمی") {
		t.Fatalf("meta before rename: %d %q %s", rec.Code, rec.Header().Get("Cache-Control"), rec.Body.String())
	}
	og := func(etag string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", "/s/p0/opengraph-image", nil)
		req.SetPathValue("id", "p0")
		if etag != "" {
			req.Header.Set("If-None-Match", etag)
		}
		rec := httptest.NewRecorder()
		handleOGImage(rec, req)
		return rec
	}
	before := og("")
	if before.Code != 200 || before.Header().Get("ETag") == "" || !strings.Contains(before.Header().Get("Cache-Control"), "must-revalidate") {
		t.Fatalf("og before rename: %d etag=%q cc=%q", before.Code, before.Header().Get("ETag"), before.Header().Get("Cache-Control"))
	}
	if !renameSofreh("p0", "جدید") {
		t.Fatal("rename failed")
	}
	if rec := meta(); !strings.Contains(rec.Body.String(), "جدید") {
		t.Fatalf("meta after rename still stale: %s", rec.Body.String())
	}
	after := og(before.Header().Get("ETag"))
	if after.Code != 200 || after.Header().Get("ETag") == before.Header().Get("ETag") {
		t.Fatalf("og after rename not fresh: %d etag=%q", after.Code, after.Header().Get("ETag"))
	}
	if rec := og(after.Header().Get("ETag")); rec.Code != 304 {
		t.Fatalf("og revalidate unchanged: %d", rec.Code)
	}
}
