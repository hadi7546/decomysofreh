package app

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func setupTicketTest(t *testing.T) {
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
	if !addTicketMessage(id, "hash-a", "هنوز هم نمی‌شه") {
		t.Fatal("own follow-up rejected")
	}
	if addTicketMessage(id, "hash-b", "مال من نیست") {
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
	if !addTicketMessage(id, "hash-a", "ممنون، شد") {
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
