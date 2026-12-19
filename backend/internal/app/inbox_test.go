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
		rows, err := inboxPage(t.Context(), q, false, false, 30, 0)
		if err != nil || len(rows) != 1 || rows[0].ID != id || len(rows[0].Thread) != 0 || rows[0].Preview == nil || *rows[0].Preview != "latest" {
			t.Fatalf("%s: %+v %v", q, rows, err)
		}
	}
	rows, err := inboxPage(t.Context(), "Bob", false, false, 30, 30)
	if err != nil || len(rows) != 2 {
		t.Fatal(err, len(rows))
	}
	if _, err := sqldb.Exec("UPDATE contact SET read=1,closed_at=1 WHERE id=?", id); err != nil {
		t.Fatal(err)
	}
	for _, unread := range []bool{false, true} {
		rows, err = inboxPage(t.Context(), "alice", unread, false, 30, 0)
		if err != nil || (len(rows) == 0) != unread {
			t.Fatal(err, rows)
		}
	}
	if _, err := sqldb.Exec("UPDATE contact SET archived_at=1 WHERE id=?", id); err != nil {
		t.Fatal(err)
	}
	rows, err = inboxPage(t.Context(), "alice", false, false, 30, 0)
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
					rows, err = inboxPage(b.Context(), "", false, false, 20, 0)
				case "search":
					rows, err = inboxPage(b.Context(), "آزمایشی", false, false, 20, 0)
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
		rows, err := inboxPage(t.Context(), term, false, false, 20, 0)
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

func TestInboxOrderFlagAndFilter(t *testing.T) {
	setupTicketTest(t)
	plain := addContact("Plain", nil, "رمز رو فراموش کردم", "hash-plain", nil)
	keyword := addContact("Buyer", nil, "لبو داغ رو پرداخت کردم ولی نیومد", "hash-buyer", nil)
	claim := addContact("Claim", nil, "سلام", "hash-claim", nil)
	if _, err := sqldb.Exec(`INSERT INTO payment_claim (id, token_hash, email, sender_hash, created_at) VALUES ('claim1','t','a@b.c','hash-claim',1)`); err != nil {
		t.Fatal(err)
	}
	rows, err := inboxPage(t.Context(), "", false, true, 30, 0)
	if err != nil || len(rows) != 2 {
		t.Fatalf("order filter: %+v %v", rows, err)
	}
	seen := map[string]bool{}
	for _, row := range rows {
		if !row.OrderRelated {
			t.Fatalf("missing flag: %+v", row)
		}
		seen[row.ID] = true
	}
	if seen[plain] || !seen[keyword] || !seen[claim] {
		t.Fatalf("wrong order tickets: %v", seen)
	}
	rows, err = inboxPage(t.Context(), "", false, false, 30, 0)
	if err != nil || len(rows) != 1 || rows[0].ID != plain || rows[0].OrderRelated {
		t.Fatalf("general inbox must exclude orders: %+v %v", rows, err)
	}
}
