package app

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// The sofreh owner can delete any item on their own sofreh (e.g. an
// offensive one); another sofreh's owner and strangers cannot.
func TestOwnerDeleteItem(t *testing.T) {
	setupTicketTest(t)
	if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('p0','s','h','من','toranj',1,'p0',0),('p1','s','h','من','toranj',2,'p0',1),('x0','s','h','دیگر','toranj',3,'x0',0)"); err != nil {
		t.Fatal(err)
	}
	if _, err := sqldb.Exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash) VALUES ('i0','p1','an','0','0','g','',1,'theirs'),('i1','x0','an','0','0','g','',2,'theirs')"); err != nil {
		t.Fatal(err)
	}
	token := newSession("p0")
	del := func(itemID, tok string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("DELETE", "/api/item/"+itemID, nil)
		req.SetPathValue("id", itemID)
		if tok != "" {
			req.AddCookie(&http.Cookie{Name: ownerCookie, Value: tok})
		}
		rec := httptest.NewRecorder()
		handleDeleteItem(rec, req)
		return rec
	}
	count := func(itemID string) int {
		var n int
		if err := sqldb.QueryRow("SELECT count(*) FROM item WHERE id = ?", itemID).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	// Stranger cannot delete.
	if rec := del("i0", ""); rec.Code != 403 || count("i0") != 1 {
		t.Fatalf("stranger delete = %d, count %d", rec.Code, count("i0"))
	}
	// Owner of another sofreh cannot delete this sofreh's item.
	if rec := del("i1", token); rec.Code != 403 || count("i1") != 1 {
		t.Fatalf("foreign owner delete = %d, count %d", rec.Code, count("i1"))
	}
	// The owner deletes an item on a continuation page of their chain.
	if rec := del("i0", token); rec.Code != 200 || count("i0") != 0 {
		t.Fatalf("owner delete = %d %s, count %d", rec.Code, rec.Body.String(), count("i0"))
	}
	// Unknown item.
	if rec := del("nope", token); rec.Code != 404 {
		t.Fatalf("unknown delete = %d", rec.Code)
	}
}
