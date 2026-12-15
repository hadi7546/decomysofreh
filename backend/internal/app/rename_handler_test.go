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
