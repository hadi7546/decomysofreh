package app

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Cat is a paid owner extra: unpaid sofrehs never render it, the
// toggle is rejected before purchase, a verified Daramet cat order
// grants it chain-wide, and the owner can then toggle it off/on.
func TestPaidCatEffect(t *testing.T) {
	setupTicketTest(t)
	setSetting("paid_items_enabled", "1")
	_, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, pub_key, username) VALUES ('p0','s','h','Hadi','toranj',1,'p0',0,'pk','someone_else'),('p1','s','h','Hadi','toranj',2,'p0',1,'pk',NULL)")
	if err != nil {
		t.Fatal(err)
	}
	if s := getSofreh("p0"); s == nil || s.Cat || s.CatPaid {
		t.Fatalf("unpaid cat = %+v", s)
	}
	token := newSession("p0")
	post := func(path, body, tok string, h func(http.ResponseWriter, *http.Request)) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", path, strings.NewReader(body))
		req.SetPathValue("id", "p0")
		if tok != "" {
			req.AddCookie(&http.Cookie{Name: ownerCookie, Value: tok})
		}
		rec := httptest.NewRecorder()
		h(rec, req)
		return rec
	}
	// Toggle before purchase: rejected.
	if rec := post("/api/sofreh/p0/owner/cat", `{"enabled":true}`, token, handleOwnerCat); rec.Code != 403 {
		t.Fatalf("unpaid toggle status %d", rec.Code)
	}
	// Order without session: rejected.
	if rec := post("/api/sofreh/p0/owner/cat-order", ``, "", handleOwnerCatOrder); rec.Code != 401 {
		t.Fatalf("unauth order status %d", rec.Code)
	}
	// Owner creates a 200,000 Toman cat order.
	rec := post("/api/sofreh/p0/owner/cat-order", ``, token, handleOwnerCatOrder)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"amount":200000`) || !strings.Contains(rec.Body.String(), `"kind":"cat"`) {
		t.Fatalf("cat order = %d %s", rec.Code, rec.Body.String())
	}
	var orderID string
	if err := sqldbRead.QueryRow("SELECT id FROM paid_order WHERE kind='cat'").Scan(&orderID); err != nil {
		t.Fatal(err)
	}
	// Still unpaid until Daramet verification.
	if s := getSofreh("p0"); s.Cat {
		t.Fatal("cat before verification")
	}
	// Verification (Daramet match / admin) grants cat chain-wide.
	if _, err := sqldb.Exec("UPDATE paid_order SET status='verified' WHERE id=?", orderID); err != nil {
		t.Fatal(err)
	}
	applyVerifiedOrder(orderID)
	if stalePaidOrder(catKind, 200000) || !stalePaidOrder(catKind, 150000) || getSofreh("p0").SnowPaid {
		t.Fatal("wrong effect or price")
	}
	for _, pid := range []string{"p0", "p1"} {
		if s := getSofreh(pid); s == nil || !s.Cat || !s.CatPaid {
			t.Fatalf("page %s cat = %+v", pid, s)
		}
	}
	var status string
	_ = sqldbRead.QueryRow("SELECT status FROM paid_order WHERE id=?", orderID).Scan(&status)
	if status != "used" {
		t.Fatalf("cat order status %s", status)
	}
	board, err := loadBoardPages(t.Context(), "p0")
	if err != nil || len(board) != 2 || !board[0].Cat || !board[1].Cat {
		t.Fatalf("guest pages: %+v %v", board, err)
	}
	// Owner toggles off and back on.
	if rec := post("/api/sofreh/p0/owner/cat", `{"enabled":false}`, token, handleOwnerCat); rec.Code != 200 {
		t.Fatalf("toggle off %d %s", rec.Code, rec.Body.String())
	}
	if s := getSofreh("p1"); s.Cat || !s.CatPaid {
		t.Fatalf("after off = %+v", s)
	}
	if rec := post("/api/sofreh/p0/owner/cat", `{"enabled":true}`, token, handleOwnerCat); rec.Code != 200 {
		t.Fatalf("toggle on %d", rec.Code)
	}
	if s := getSofreh("p0"); !s.Cat {
		t.Fatal("cat after toggle on")
	}
	// Continuation inherits paid cat.
	pages := sofrehPages("p0")
	contID, err := createContinuation(pages[len(pages)-1])
	if err != nil {
		t.Fatal(err)
	}
	if s := getSofreh(contID); s == nil || !s.Cat {
		t.Fatalf("continuation cat = %+v", s)
	}
	// Owner picks where the cat sits; it sticks chain-wide and on the board.
	if s := getSofreh("p0"); s.CatPosition != "top-left" {
		t.Fatalf("default position %q", s.CatPosition)
	}
	if rec := post("/api/sofreh/p0/owner/cat-position", `{"position":"top-right"}`, token, handleOwnerCatPosition); rec.Code != 200 {
		t.Fatalf("position %d %s", rec.Code, rec.Body.String())
	}
	if rec := post("/api/sofreh/p0/owner/cat-position", `{"position":"ceiling"}`, token, handleOwnerCatPosition); rec.Code != 400 {
		t.Fatalf("bad position %d", rec.Code)
	}
	board, err = loadBoardPages(t.Context(), "p0")
	if err != nil || len(board) == 0 || board[0].CatPosition != "top-right" || getSofreh("p1").CatPosition != "top-right" {
		t.Fatalf("board position: %+v %v", board, err)
	}
	// Owner can fix the cat where they tapped on the sofreh preview and
	// stop guests dragging it; it sticks chain-wide and on the board.
	if rec := post("/api/sofreh/p0/owner/cat-position", `{"movable":false,"x":38.5,"y":22}`, token, handleOwnerCatPosition); rec.Code != 200 {
		t.Fatalf("cat settings %d %s", rec.Code, rec.Body.String())
	}
	if rec := post("/api/sofreh/p0/owner/cat-position", `{"movable":false,"x":140,"y":22}`, token, handleOwnerCatPosition); rec.Code != 400 {
		t.Fatalf("bad cat point %d", rec.Code)
	}
	board, err = loadBoardPages(t.Context(), "p0")
	if err != nil || len(board) == 0 || board[0].CatMovable || board[0].CatX == nil || *board[0].CatX != 38.5 || getSofreh("p1").CatMovable {
		t.Fatalf("board cat settings: %+v %v", board, err)
	}
	// Buying again is a no-op success, not a second charge.
	if rec := post("/api/sofreh/p0/owner/cat-order", ``, token, handleOwnerCatOrder); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"catPaid":true`) {
		t.Fatalf("rebuy = %d %s", rec.Code, rec.Body.String())
	}
}
