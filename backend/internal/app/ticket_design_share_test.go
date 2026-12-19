package app

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func setupTicketTest(t testing.TB) {
	t.Helper()
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	t.Cleanup(func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead })
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { sqldb.Close(); sqldbRead.Close() })
}

func TestTicketThreadAndOwnership(t *testing.T) {
	setupTicketTest(t)
	// Pre-thread ticket, backfilled on next openDB is covered by schema
	// insert here simulating the migrated shape instead:
	id := addContact("", nil, "سلام، وارد نمی‌شم", "hash-a", nil)
	if addTicketMessage(id, "hash-a", "هنوز هم نمی‌شه") != ticketMsgOK {
		t.Fatal("own follow-up rejected")
	}
	if addTicketMessage(id, "hash-b", "مال من نیست") != ticketMsgNotFound {
		t.Fatal("foreign follow-up accepted")
	}
	reply := "رمز رو چک کن"
	if !replyContact(id, &reply) {
		t.Fatal("admin reply failed")
	}
	tickets := contactMessagesForSender("hash-a", 50)
	if len(tickets) != 1 || len(tickets[0].Thread) != 3 {
		t.Fatalf("thread = %+v", tickets)
	}
	if tickets[0].Thread[2].Sender != "admin" || tickets[0].Thread[2].Message != reply {
		t.Fatalf("last bubble = %+v", tickets[0].Thread[2])
	}
	if got := contactMessagesForSender("hash-b", 50); len(got) != 0 {
		t.Fatalf("other sender sees %d tickets", len(got))
	}
	var unread int
	_ = sqldb.QueryRow("SELECT read FROM contact WHERE id = ?", id).Scan(&unread)
	if unread != 1 {
		t.Fatal("admin reply must mark read")
	}
	if addTicketMessage(id, "hash-a", "ممنون، شد") != ticketMsgOK {
		t.Fatal("follow-up after reply rejected")
	}
	_ = sqldb.QueryRow("SELECT read FROM contact WHERE id = ?", id).Scan(&unread)
	if unread != 0 {
		t.Fatal("user follow-up must mark unread")
	}
	admin := listContacts(10)
	if len(admin) != 1 || len(admin[0].Thread) != 4 {
		t.Fatalf("admin thread = %+v", admin)
	}
}

func TestDesignEditAndUsernameShare(t *testing.T) {
	setupTicketTest(t)
	_, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, pub_key, username) VALUES ('p0','s','h','هادی','toranj',1,'p0',0,'pk','hadi_2026'),('p1','s','h','هادی','toranj',2,'p0',1,'pk',NULL)")
	if err != nil {
		t.Fatal(err)
	}
	// Default on: resolves before any toggle.
	if got := sofrehIDByUsername("hadi_2026"); got != "p0" {
		t.Fatalf("default resolve = %q", got)
	}
	token := newSession("p1")
	// Design change from a continuation page hits the whole group.
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("design", "kashan")
	_ = mw.Close()
	req := httptest.NewRequest("POST", "/api/sofreh/p1/owner/design", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.SetPathValue("id", "p1")
	req.AddCookie(&http.Cookie{Name: ownerCookie, Value: token})
	rec := httptest.NewRecorder()
	handleOwnerDesign(rec, req)
	if rec.Code != 200 {
		t.Fatalf("design status %d %s", rec.Code, rec.Body.String())
	}
	for _, pid := range []string{"p0", "p1"} {
		if s := getSofreh(pid); s == nil || s.Design != "kashan" {
			t.Fatalf("page %s design = %+v", pid, s)
		}
	}
	// No session: rejected.
	req2 := httptest.NewRequest("POST", "/api/sofreh/p0/owner/design", strings.NewReader(""))
	req2.SetPathValue("id", "p0")
	rec2 := httptest.NewRecorder()
	handleOwnerDesign(rec2, req2)
	if rec2.Code != 401 {
		t.Fatalf("unauth design status %d", rec2.Code)
	}
	// Toggle off: link stops resolving; back on: resolves again.
	if !setUsernameShare("p0", false) || sofrehIDByUsername("hadi_2026") != "" {
		t.Fatal("share off still resolves")
	}
	if !setUsernameShare("p1", true) || sofrehIDByUsername("hadi_2026") != "p0" {
		t.Fatal("share on does not resolve")
	}
}

func TestTicketCloseAndSenderBlock(t *testing.T) {
	setupTicketTest(t)
	// Sender with a linked username (same-browser creator hash).
	if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, pub_key, username, creator_hash) VALUES ('s0','s','h','سارا','toranj',1,'s0',0,'pk','sara_2026','hash-a')"); err != nil {
		t.Fatal(err)
	}
	id := addContact("سارا", nil, "سلام", "hash-a", nil)
	// Close: follow-up rejected as closed, user list shows closed.
	if !setTicketClosed(id, true) {
		t.Fatal("close failed")
	}
	if got := addTicketMessage(id, "hash-a", "هنوز اینجام"); got != ticketMsgClosed {
		t.Fatalf("closed follow-up = %d", got)
	}
	if tickets := contactMessagesForSender("hash-a", 50); len(tickets) != 1 || !tickets[0].Closed {
		t.Fatalf("user tickets after close = %+v", tickets)
	}
	if admin := listContacts(10); len(admin) != 1 || !admin[0].Closed || admin[0].Blocked {
		t.Fatalf("admin after close = %+v", admin)
	}
	// Reopen: follow-up works again.
	if !setTicketClosed(id, false) || addTicketMessage(id, "hash-a", "دوباره سلام") != ticketMsgOK {
		t.Fatal("reopen follow-up failed")
	}
	// Block: by hash and by linked username; other senders unaffected.
	if !setSenderBlocked(id, true) {
		t.Fatal("block failed")
	}
	if !ticketSenderBlocked("hash-a", nil) {
		t.Fatal("blocked sender not detected by hash")
	}
	sofrehID := "s0"
	if !ticketSenderBlocked("some-other-browser", &sofrehID) {
		t.Fatal("blocked sender not detected by username")
	}
	if ticketSenderBlocked("hash-b", nil) {
		t.Fatal("unrelated sender blocked")
	}
	if admin := listContacts(10); len(admin) != 1 || !admin[0].Blocked {
		t.Fatalf("admin after block = %+v", admin)
	}
	// Existing tickets stay visible to the blocked sender.
	if tickets := contactMessagesForSender("hash-a", 50); len(tickets) != 1 {
		t.Fatalf("blocked sender tickets = %+v", tickets)
	}
	// Unblock clears both.
	if !setSenderBlocked(id, false) || ticketSenderBlocked("hash-a", nil) || ticketSenderBlocked("some-other-browser", &sofrehID) {
		t.Fatal("unblock failed")
	}
	if setTicketClosed("no-such-id", true) || setSenderBlocked("no-such-id", true) {
		t.Fatal("moderating missing ticket succeeded")
	}
}

func TestPublicSofrehs(t *testing.T) {
	setupTicketTest(t)
	disabled := httptest.NewRecorder()
	handlePublicSofrehs(disabled, httptest.NewRequest("GET", "/api/public-sofrehs", nil))
	if disabled.Code != 404 {
		t.Fatalf("disabled public canvas %d %s", disabled.Code, disabled.Body.String())
	}
	_, err := sqldb.Exec(`INSERT INTO sofreh (id,owner_salt,owner_hash,name,design,created_at,group_id,page)
 VALUES ('root','s','h','هادی','toranj',1,'root',0),('private','s','h','hidden','toranj',2,'private',0),('gone','s','h','deleted','toranj',3,'gone',0);
 UPDATE sofreh SET deleted_at=4,is_public=1 WHERE id='gone'`)
	if err != nil {
		t.Fatal(err)
	}
	page, err := createContinuation(*getSofreh("root"))
	if err != nil {
		t.Fatal(err)
	}
	check := func(want string) {
		t.Helper()
		rec := httptest.NewRecorder()
		servePublicSofrehs(rec, httptest.NewRequest("GET", "/api/public-sofrehs", nil))
		if rec.Code != 200 || strings.TrimSpace(rec.Body.String()) != want {
			t.Fatalf("list %d %s", rec.Code, rec.Body.String())
		}
	}
	toggle := func(token, value string, status int) {
		t.Helper()
		req := httptest.NewRequest("POST", "/api/sofreh/"+page+"/owner/public", strings.NewReader(`{"public":`+value+`}`))
		req.SetPathValue("id", page)
		req.AddCookie(&http.Cookie{Name: ownerCookie, Value: token})
		rec := httptest.NewRecorder()
		handleOwnerPublic(rec, req)
		if rec.Code != status {
			t.Fatalf("toggle %d %s", rec.Code, rec.Body.String())
		}
	}
	// The public toggle is removed: the endpoint is closed for everyone.
	toggle("", "true", 404)
	toggle(newSession("private"), "true", 404)
	check("[]")
	token := newSession(page)
	_, err = sqldb.Exec(`INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash, reported) VALUES
 ('a',?,'tea',0.25,0.75,'guest','secret',1,'a',0),
 ('b','root','tea',0.5,0.5,'reported','hidden',2,'b',1)`, page)
	if err != nil {
		t.Fatal(err)
	}
	toggle(token, "true", 404)
	if !setPublic(page, true) {
		t.Fatal("setPublic on failed")
	}
	next, err := createContinuation(*getSofreh("root"))
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"root", page, next} {
		if !getSofreh(id).Public {
			t.Fatal(id)
		}
	}
	check(`[{"id":"root","name":"هادی","design":"toranj","image":null,"snow":false}]`)
	if !setPublic(page, false) {
		t.Fatal("setPublic off failed")
	}
	if getSofreh(next).Public {
		t.Fatal("continuation still public")
	}
	check("[]")
}
