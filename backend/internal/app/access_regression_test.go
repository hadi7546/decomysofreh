package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Use real SQLite sessions and exercise the handlers with the same headers as
// the API. Keep rate buckets local so repeated runs do not affect other tests.
func setupAccessTest(t *testing.T) {
	t.Helper()
	setupTicketTest(t)
	oldHits, oldFails := hits, fails
	hits, fails = newHitTable(), newHitTable()
	t.Cleanup(func() { hits, fails = oldHits, oldFails })
}

func accessRequest(t *testing.T, fn http.HandlerFunc, r *http.Request, want int) *httptest.ResponseRecorder {
	t.Helper()
	w := httptest.NewRecorder()
	globalHeaders(fn).ServeHTTP(w, r)
	if w.Code != want {
		t.Fatalf("%s %s got %d, want %d: %s", r.Method, r.URL, w.Code, want, w.Body.String())
	}
	return w
}

func TestAccessHideNamesAcrossCachedPages(t *testing.T) {
	setupAccessTest(t)
	_, err := sqldb.Exec(`
 INSERT INTO sofreh (id,owner_salt,owner_hash,name,design,created_at,group_id,page,pub_key) VALUES
 ('root','s','h','a','toranj',1,'root',0,'pk'),
 ('child','s','h','a','toranj',2,'root',1,'pk'),
 ('other','s','h','b','toranj',3,'other',0,'pk');
 INSERT INTO item (id,sofreh_id,kind,x,y,guest,message,created_at,guest_hash,enc) VALUES
 ('a','root','tea',0.5,0.5,'RootGuest','private-letter',1,'one',NULL),
 ('b','child','tea',0.5,0.5,'ChildGuest','',2,'two','{"ct":"sealed-letter"}')`)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { boardCacheBust("root") })
	owner := &http.Cookie{Name: ownerCookie, Value: newSession("root")}
	foreign := &http.Cookie{Name: ownerCookie, Value: newSession("other")}
	toggle := func(cookie *http.Cookie, body string, want int) {
		t.Helper()
		r := httptest.NewRequest("POST", "/api/sofreh/child/owner/hide-names", strings.NewReader(body))
		r.SetPathValue("id", "child")
		if cookie != nil {
			r.AddCookie(cookie)
		}
		accessRequest(t, handleHideNames, r, want)
	}
	board := func(id, etag string, hidden bool) string {
		t.Helper()
		r := httptest.NewRequest("GET", "/api/sofreh/"+id+"/items", nil)
		r.SetPathValue("id", id)
		r.Header.Set("If-None-Match", etag)
		w := accessRequest(t, handleBoardItems, r, 200)
		tag := w.Header().Get("ETag")
		if tag == "" || tag == etag || strings.Contains(w.Body.String(), "-letter") {
			t.Fatal("missing or stale validator, or private letter in public board", w.Body.String())
		}
		var data struct{ Pages []boardPage }
		if err := json.Unmarshal(w.Body.Bytes(), &data); err != nil || len(data.Pages) != 2 {
			t.Fatal(err, w.Body.String())
		}
		for i, name := range []string{"RootGuest", "ChildGuest"} {
			p := data.Pages[i]
			if hidden {
				name = ""
			}
			if p.HideNames != hidden || len(p.Items) != 1 || p.Items[0].Guest != name {
				t.Fatalf("page %d: %+v", i, p)
			}
		}
		r.Header.Set("If-None-Match", tag)
		if cached := accessRequest(t, handleBoardItems, r, 304); cached.Body.Len() != 0 {
			t.Fatal("304 returned a body")
		}
		return tag
	}
	const hide = `{"hideNames":true}`
	toggle(nil, hide, 401)
	toggle(foreign, hide, 401)
	toggle(owner, `{"hideNames":"true"}`, 400)
	root, child := board("root", "", false), board("child", "", false)
	toggle(owner, hide, 200)
	root, child = board("root", root, true), board("child", child, true)

	r := httptest.NewRequest("GET", "/api/sofreh/root/owner", nil)
	r.SetPathValue("id", "root")
	r.AddCookie(owner)
	view := accessRequest(t, handleOwnerView, r, 200)
	r = httptest.NewRequest("GET", "/api/admin/guests?id=child", nil)
	accessRequest(t, handleAdminGuests, r, 404)
	r.AddCookie(&http.Cookie{Name: adminCookie, Value: newAdminSession()})
	guests := accessRequest(t, handleAdminGuests, r, 200)
	for _, resp := range []*httptest.ResponseRecorder{view, guests} {
		if resp.Header().Get("Cache-Control") != "no-store" || !strings.Contains(resp.Body.String(), "RootGuest") || !strings.Contains(resp.Body.String(), "ChildGuest") {
			t.Fatal("private guest list missing names or cache protection", resp.Body.String())
		}
	}
	if strings.Contains(guests.Body.String(), "-letter") {
		t.Fatal("admin guest list leaked private letter")
	}
	toggle(owner, `{"hideNames":false}`, 200)
	board("root", root, false)
	board("child", child, false)
}

func TestAccessAdminReplyToExistingTicket(t *testing.T) {
	setupAccessTest(t)
	id := addContact("", nil, "private-question", "sender-hash", nil)
	admin := &http.Cookie{Name: adminCookie, Value: newAdminSession()}
	reply := func(cookie *http.Cookie, text string, want int) {
		t.Helper()
		body := `{"id":"` + id + `","reply":"` + text + `"}`
		r := httptest.NewRequest("POST", "/api/admin/contact-reply", strings.NewReader(body))
		if cookie != nil {
			r.AddCookie(cookie)
		}
		accessRequest(t, handleAdminContactReply, r, want)
	}
	reply(nil, "unauthorized", 404)
	reply(admin, "private-answer", 200)
	reply(admin, strings.Repeat("س", 2001), 400)
	var read, count int
	var stored string
	err := sqldb.QueryRow(`SELECT read,reply,(SELECT count(*) FROM contact_message WHERE contact_id=contact.id AND sender='admin') FROM contact WHERE id=?`, id).Scan(&read, &stored, &count)
	if err != nil || read != 1 || stored != "private-answer" || count != 1 {
		t.Fatalf("reply state: %d %q %d %v", read, stored, count, err)
	}
	// Public support is now closed. A valid admin reply must still stay private.
	r := httptest.NewRequest("GET", "/api/tickets", nil)
	w := accessRequest(t, handleMyTickets, r, 200)
	if strings.Contains(w.Body.String(), "private-") || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal(w.Body.String())
	}
	reply(admin, " ", 200)
	if err := sqldb.QueryRow("SELECT reply IS NULL AND reply_at IS NULL FROM contact WHERE id=?", id).Scan(&read); err != nil || read != 1 {
		t.Fatal("clearing reply failed", err)
	}
}

func TestAccessLoginLimitsAndHeaders(t *testing.T) {
	setupAccessTest(t)
	if _, err := sqldb.Exec(`INSERT INTO sofreh (id,owner_salt,owner_hash,name,design,created_at,kdf_salt) VALUES ('first','s','h','a','toranj',1,'salt'),('second','s','h','b','toranj',2,'salt')`); err != nil {
		t.Fatal(err)
	}
	login := func(id, ip, forwarded string) *http.Request {
		r := httptest.NewRequest("POST", "/api/sofreh/"+id+"/owner/login", strings.NewReader("{}"))
		r.SetPathValue("id", id)
		r.Header.Set("X-Real-IP", ip)
		r.Header.Set("X-Forwarded-For", forwarded)
		return r
	}
	for _, chunked := range []bool{false, true} {
		r := httptest.NewRequest("POST", "/api/sofreh/first/owner/login", strings.NewReader(`{"authKey":"`+strings.Repeat("a", maxJSONBody)+`"}`))
		r.SetPathValue("id", "first")
		if chunked {
			r.ContentLength = -1
			r.TransferEncoding = []string{"chunked"}
		}
		accessRequest(t, handleOwnerLogin, r, 413)
	}
	for range 5 {
		accessRequest(t, handleOwnerLogin, login("first", "192.0.2.1", "192.0.2.2"), 401)
	}
	locked := accessRequest(t, handleOwnerLogin, login("first", "192.0.2.1", "192.0.2.3"), 429)
	if locked.Header().Get("Cross-Origin-Opener-Policy") != "same-origin" || !strings.HasPrefix(locked.Header().Get("Strict-Transport-Security"), "max-age=63072000") {
		t.Fatal("missing security headers on error", locked.Header())
	}
	accessRequest(t, handleOwnerLogin, login("second", "192.0.2.1", ""), 401)
	accessRequest(t, handleOwnerLogin, login("first", "192.0.2.4", ""), 401)
	accessRequest(t, handleOwnerLogin, login("missing", "192.0.2.1", ""), 404)
}

// An unreadable sealed record must not break access to other letters or
// expose its legacy plaintext fallback.
func TestAccessLegacyDownloadAndCorruptLetter(t *testing.T) {
	setupAccessTest(t)
	previous := unlockAtMs
	unlockAtMs = 0
	t.Cleanup(func() { unlockAtMs = previous })
	stored := newHex(16)
	if err := os.MkdirAll(fileDir(), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(fileDir(), stored), []byte("legacy document"), 0600); err != nil {
		t.Fatal(err)
	}
	_, err := sqldb.Exec(`
 INSERT INTO sofreh (id,owner_salt,owner_hash,name,design,created_at,pub_key) VALUES ('docs','s','h','a','toranj',1,'pk');
 INSERT INTO item (id,sofreh_id,kind,x,y,guest,message,created_at,guest_hash,enc,file_name,file_stored) VALUES
 ('doc','docs','tea',0.5,0.5,'Alice','valid-letter',1,'one',NULL,'a"b%25.txt',?),
 ('broken','docs','tea',0.2,0.2,'Bob','private-fallback',2,'two','{',NULL,NULL)`, stored)
	if err != nil {
		t.Fatal(err)
	}
	owner := &http.Cookie{Name: ownerCookie, Value: newSession("docs")}
	r := httptest.NewRequest("GET", "/api/sofreh/docs/owner", nil)
	r.SetPathValue("id", "docs")
	r.AddCookie(owner)
	view := accessRequest(t, handleOwnerView, r, 200)
	if !strings.Contains(view.Body.String(), "valid-letter") || !strings.Contains(view.Body.String(), "Bob") || strings.Contains(view.Body.String(), "private-fallback") {
		t.Fatal(view.Body.String())
	}
	for _, tc := range []struct {
		id                    string
		anonymous, authorized int
	}{{"missing", 404, 404}, {"broken", 401, 404}, {"doc", 401, 200}} {
		r := httptest.NewRequest("GET", "/api/item/"+tc.id+"/file", nil)
		r.SetPathValue("id", tc.id)
		accessRequest(t, handleItemFile, r, tc.anonymous)
		r.AddCookie(owner)
		w := accessRequest(t, handleItemFile, r, tc.authorized)
		if tc.authorized == 200 && (w.Header().Get("Content-Disposition") != "attachment; filename*=UTF-8''a%22b%2525.txt" || w.Header().Get("Cache-Control") != "no-store" || w.Body.String() != "legacy document") {
			t.Fatal(w.Header(), w.Body.String())
		}
	}
}
