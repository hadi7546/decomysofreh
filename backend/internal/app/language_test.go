package app

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Owner picks the guest language in settings: default Persian, English
// applies chain-wide, meta/mine report it, bad values and strangers
// are rejected, and a continuation page inherits it.
func TestOwnerLanguageSetting(t *testing.T) {
	setupTicketTest(t)
	_, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, pub_key, username) VALUES ('p0','s','h','Hadi','toranj',1,'p0',0,'pk','hadi_2026'),('p1','s','h','Hadi','toranj',2,'p0',1,'pk',NULL)")
	if err != nil {
		t.Fatal(err)
	}
	if s := getSofreh("p0"); s == nil || s.Language != "fa" {
		t.Fatalf("default language = %+v", s)
	}
	token := newSession("p0")
	post := func(id, body, tok string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "/api/sofreh/"+id+"/owner/language", strings.NewReader(body))
		req.SetPathValue("id", id)
		if tok != "" {
			req.AddCookie(&http.Cookie{Name: ownerCookie, Value: tok})
		}
		rec := httptest.NewRecorder()
		handleOwnerLanguage(rec, req)
		return rec
	}
	// No session: rejected, nothing changes.
	if rec := post("p0", `{"language":"en"}`, ""); rec.Code != 401 {
		t.Fatalf("unauth language status %d", rec.Code)
	}
	// Bad value: rejected.
	if rec := post("p0", `{"language":"de"}`, token); rec.Code != 400 {
		t.Fatalf("bad language status %d", rec.Code)
	}
	// From a continuation page, the whole group switches.
	if rec := post("p1", `{"language":"en"}`, token); rec.Code != 200 {
		t.Fatalf("language status %d %s", rec.Code, rec.Body.String())
	}
	for _, pid := range []string{"p0", "p1"} {
		if s := getSofreh(pid); s == nil || s.Language != "en" {
			t.Fatalf("page %s language = %+v", pid, s)
		}
	}
	// Meta (proxy label + page metadata) reports English.
	req := httptest.NewRequest("GET", "/api/sofreh/p0/meta", nil)
	req.SetPathValue("id", "p0")
	rec := httptest.NewRecorder()
	handleSofrehMeta(rec, req)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"language":"en"`) {
		t.Fatalf("meta = %d %s", rec.Code, rec.Body.String())
	}
	// A continuation page created now inherits English.
	pages := sofrehPages("p0")
	contID, err := createContinuation(pages[len(pages)-1])
	if err != nil {
		t.Fatal(err)
	}
	if s := getSofreh(contID); s == nil || s.Language != "en" {
		t.Fatalf("continuation language = %+v", s)
	}
	// Paid items are off on an English sofreh even with the public
	// toggle on, for guests and the admin session alike, on every
	// page; a new paid order is rejected server-side too.
	setSetting("paid_items_enabled", "1")
	guest := &http.Request{Header: http.Header{}}
	admin := &http.Request{Header: http.Header{}}
	admin.AddCookie(&http.Cookie{Name: adminCookie, Value: newAdminSession()})
	for _, pid := range []string{"p0", "p1", contID} {
		if paidVisibleForSofreh(guest, pid) || paidVisibleForSofreh(admin, pid) {
			t.Fatalf("paid items visible on English page %s", pid)
		}
	}
	orderReq := httptest.NewRequest("POST", "/api/sofreh/p0/paid-order", strings.NewReader(`{"kind":"chocolate"}`))
	orderReq.SetPathValue("id", "p0")
	orderRec := httptest.NewRecorder()
	handlePaidOrderCreate(orderRec, orderReq)
	if orderRec.Code != 403 {
		t.Fatalf("English paid order status %d %s", orderRec.Code, orderRec.Body.String())
	}
	placeReq := httptest.NewRequest("POST", "/api/sofreh/p0/items", strings.NewReader(`{"kind":"chocolate","x":0.5,"y":0.5,"guest":"Emma","message":"hi"}`))
	placeReq.SetPathValue("id", "p0")
	placeRec := httptest.NewRecorder()
	handlePlaceItem(placeRec, placeReq)
	if placeRec.Code != 403 {
		t.Fatalf("English paid placement status %d %s", placeRec.Code, placeRec.Body.String())
	}
	// Back to Persian.
	if rec := post("p0", `{"language":"fa"}`, token); rec.Code != 200 {
		t.Fatalf("language back status %d", rec.Code)
	}
	if s := getSofreh("p0"); s == nil || s.Language != "fa" {
		t.Fatalf("language back = %+v", s)
	}
	if !paidVisibleForSofreh(guest, "p0") {
		t.Fatal("paid items must return when the sofreh is Persian again")
	}
}
