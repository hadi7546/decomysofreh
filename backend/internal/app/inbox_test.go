package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestInboxSearch(t *testing.T) {
	setupTicketTest(t)
	id := addContact("Alice", nil, "سلام", "hash-a", nil)
	addTicketMessage(id, "hash-a", "100%_match")
	addTicketMessage(id, "hash-a", "latest")
	for i := 0; i < 32; i++ {
		addContact("Bob", nil, "100xxmatch", "hash-b", nil)
	}
	for _, q := range []string{"@ALICE", "سلام", "100%_", "latest", "#hash-a"} {
		rows, err := inboxPage(t.Context(), q, false, 30, 0)
		if err != nil || len(rows) != 1 || rows[0].ID != id || len(rows[0].Thread) != 0 || rows[0].Preview == nil || *rows[0].Preview != "latest" {
			t.Fatalf("%s: %+v %v", q, rows, err)
		}
	}
	rows, err := inboxPage(t.Context(), "Bob", false, 30, 30)
	if err != nil || len(rows) != 2 {
		t.Fatal(err, len(rows))
	}
	if _, err := sqldb.Exec("UPDATE contact SET read=1,closed_at=1 WHERE id=?", id); err != nil {
		t.Fatal(err)
	}
	for _, unread := range []bool{false, true} {
		rows, err = inboxPage(t.Context(), "alice", unread, 30, 0)
		if err != nil || (len(rows) == 0) != unread {
			t.Fatal(err, rows)
		}
	}
	if _, err := sqldb.Exec("UPDATE contact SET archived_at=1 WHERE id=?", id); err != nil {
		t.Fatal(err)
	}
	rows, err = inboxPage(t.Context(), "alice", false, 30, 0)
	if err != nil || len(rows) != 0 {
		t.Fatal(err, rows)
	}
}

func BenchmarkInbox(b *testing.B) {
	setupTicketTest(b)
	for i := 0; i < 200; i++ {
		id := addContact("Alice", nil, "سلام", "hash-a", nil)
		for j := 0; j < 10; j++ {
			if addTicketMessage(id, "hash-a", "پیام آزمایشی") != ticketMsgOK {
				b.Fatal("seed")
			}
		}
	}
	for _, name := range []string{"full", "summary", "search"} {
		b.Run(name, func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				var rows []ContactMessage
				var err error
				switch name {
				case "full":
					rows, err = moreContacts(20, 0)
				case "summary":
					rows, err = inboxPage(b.Context(), "", false, 20, 0)
				case "search":
					rows, err = inboxPage(b.Context(), "آزمایشی", false, 20, 0)
				}
				if err != nil || len(rows) != 20 {
					b.Fatal(err, len(rows))
				}
			}
		})
	}
}

func TestInboxDetailAndLinkedSearch(t *testing.T) {
	setupTicketTest(t)
	_, err := sqldb.Exec("INSERT INTO sofreh (id,owner_salt,owner_hash,name,design,created_at,page,username,creator_hash) VALUES ('board','s','h','شب یلدا','toranj',1,0,'hadi_2026','sender')")
	if err != nil {
		t.Fatal(err)
	}
	id := addContact("Alice", nil, "opening", "sender", nil)
	addTicketMessage(id, "sender", "followup")
	for _, term := range []string{"@hadi_2026", "شب یلدا"} {
		rows, err := inboxPage(t.Context(), term, false, 20, 0)
		if err != nil || len(rows) != 1 || rows[0].Username == nil || *rows[0].Username != "hadi_2026" {
			t.Fatal(rows, err)
		}
	}
	req := httptest.NewRequest("GET", "/api/admin/inbox?id="+id, nil)
	rec := httptest.NewRecorder()
	handleInbox(rec, req)
	if rec.Code != 404 || rec.Body.Len() != 0 {
		t.Fatal(rec.Code)
	}
	req.AddCookie(&http.Cookie{Name: adminCookie, Value: newAdminSession()})
	rec = httptest.NewRecorder()
	handleInbox(rec, req)
	var ticket ContactMessage
	if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &ticket) != nil || ticket.ID != id || len(ticket.Thread) != 2 {
		t.Fatal(rec.Code, rec.Body.String())
	}
	if _, err := sqldb.Exec("UPDATE contact SET archived_at=1"); err != nil {
		t.Fatal(err)
	}
	rec = httptest.NewRecorder()
	handleInbox(rec, req)
	if rec.Code != 404 {
		t.Fatal(rec.Code)
	}
}
