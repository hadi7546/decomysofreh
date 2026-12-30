package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestTicketWorkflowIsolationAndTransitions(t *testing.T) {
	setupAccessTest(t)
	if _, err := sqldb.Exec(`INSERT INTO admin_user(username,password_hash,created_at) VALUES ('staff','x',1),('finops','x',2),('analyst','x',3);
 INSERT INTO admin_role VALUES ('staff','support'),('finops','finance'),('analyst','analyst')`); err != nil {
		t.Fatal(err)
	}
	id := addContact("Tara", nil, "hello", "hash-a", nil)
	addContact("Tara", nil, "hello again", "hash-a", nil)
	order := addContact("Buyer", nil, "سفارش", "hash-b", nil)
	staff, finance, analyst := newAdminSessionFor("staff"), newAdminSessionFor("finops"), newAdminSessionFor("analyst")
	write := func(token, id, assignee string, want int) {
		t.Helper()
		body := `{"id":"` + id + `","assignee":"` + assignee + `","note":"internal-only","status":"in-progress","version":0}`
		r := httptest.NewRequest("POST", "/api/admin/ticket-workflow", strings.NewReader(body))
		r.AddCookie(&http.Cookie{Name: adminCookie, Value: token})
		accessRequest(t, handleTicketWorkflow, r, want)
	}
	get := func(token, query string, want int) string {
		t.Helper()
		r := httptest.NewRequest("GET", "/api/admin/inbox?"+query, nil)
		r.AddCookie(&http.Cookie{Name: adminCookie, Value: token})
		return accessRequest(t, handleInbox, r, want).Body.String()
	}
	write("", id, "staff", 404)
	write(analyst, id, "staff", 404)
	write(finance, id, "finops", 404)
	get(finance, "id="+id, 404)
	get(finance, "order=0", 404)
	write(staff, id, "finops", 400)
	write(staff, id, "analyst", 400)
	write(staff, id, "staff", 200)
	write(staff, id, "staff", 409)
	write(finance, order, "finops", 200)
	var result struct{ Workflow ticketWorkflow }
	if err := json.Unmarshal([]byte(get(staff, "id="+id, 200)), &result); err != nil {
		t.Fatal(err)
	}
	flow := result.Workflow
	if len(flow.Notes) != 1 || flow.Notes[0].Body != "internal-only" || flow.Notes[0].Author != "staff" || len(flow.History) != 1 || flow.Version != 1 {
		t.Fatalf("workflow: %+v", flow)
	}
	if strings.Contains(get(staff, "", 200), "internal-only") || len(threadFor(id)) != 1 {
		t.Fatal("internal note leaked into list or customer thread")
	}
	check := func(status string, want int) {
		t.Helper()
		rows, err := filteredInbox(t.Context(), "Tara", false, false, 10, 0, status, "staff", false)
		if err != nil || len(rows) != want {
			t.Fatalf("%s got %d want %d: %v", status, len(rows), want, err)
		}
	}
	check("in-progress", 1)
	check("unanswered", 1)
	if !strings.Contains(get(staff, "assignment=mine&status=in-progress", 200), id) {
		t.Fatal("assigned ticket missing")
	}
	answer := "ok"
	if !replyContact(id, &answer) {
		t.Fatal("reply")
	}
	check("waiting", 1)
	check("unanswered", 0)
	if addTicketMessage(id, "hash-a", "thanks") != ticketMsgOK {
		t.Fatal("follow-up")
	}
	check("new", 1)
	check("unanswered", 1)
	if !setTicketClosed(id, true) {
		t.Fatal("close")
	}
	check("resolved", 1)
	check("open", 0)
	if _, err := sqldb.Exec("DELETE FROM admin_user WHERE username='staff'"); err != nil {
		t.Fatal(err)
	}
	check("resolved", 0)
}
