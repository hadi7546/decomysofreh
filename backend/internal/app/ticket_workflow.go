package app

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strings"
)

const ticketOpenExpr = "(contact.closed_at IS NULL)"
const ticketUnansweredExpr = "(" + ticketOpenExpr + " AND COALESCE((SELECT sender FROM contact_message WHERE contact_id=contact.id ORDER BY created_at DESC,rowid DESC LIMIT 1),CASE WHEN contact.reply IS NULL THEN 'user' ELSE 'admin' END)='user')"
const ticketStatusExpr = "(CASE WHEN contact.closed_at IS NOT NULL THEN 'resolved' ELSE COALESCE((SELECT status FROM admin_ticket_workflow WHERE contact_id=contact.id),CASE WHEN " + ticketUnansweredExpr + " THEN 'new' ELSE 'waiting' END) END)"
const ticketAssigneeExpr = "COALESCE((SELECT assignee FROM admin_ticket_workflow WHERE contact_id=contact.id),'')"

func ensureTicketWorkflowSchema() error {
	_, err := sqldb.Exec(`
 CREATE TABLE IF NOT EXISTS admin_ticket_workflow(
 contact_id TEXT PRIMARY KEY REFERENCES contact(id) ON DELETE CASCADE,
 status TEXT NOT NULL, assignee TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS admin_ticket_note(
 contact_id TEXT NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
 author TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS ticket_notes_by_contact ON admin_ticket_note(contact_id, created_at);
 CREATE TRIGGER IF NOT EXISTS ticket_workflow_message AFTER INSERT ON contact_message
 BEGIN
 INSERT INTO admin_ticket_workflow(contact_id,status,version)
 SELECT NEW.contact_id, CASE WHEN NEW.sender='admin' THEN 'waiting' ELSE 'new' END, 1
 WHERE EXISTS(SELECT 1 FROM contact_message WHERE contact_id=NEW.contact_id AND rowid<>NEW.rowid)
 ON CONFLICT(contact_id) DO UPDATE SET status=excluded.status,version=version+1;
 END;
 CREATE TRIGGER IF NOT EXISTS ticket_workflow_closed AFTER UPDATE OF closed_at ON contact
 BEGIN
 UPDATE admin_ticket_workflow SET version=version+1 WHERE contact_id=NEW.id;
 END;
 CREATE TRIGGER IF NOT EXISTS ticket_workflow_unassign AFTER DELETE ON admin_user
 BEGIN
 UPDATE admin_ticket_workflow SET assignee='',version=version+1 WHERE assignee=OLD.username;
 END;`)
	return err
}

type ticketNote struct {
	Author    string `json:"author"`
	Body      string `json:"body"`
	CreatedAt int64  `json:"createdAt"`
}
type ticketLink struct {
	ID        string `json:"id"`
	CreatedAt int64  `json:"createdAt"`
	Order     bool   `json:"order"`
}
type ticketPurchase struct {
	Code      string `json:"code"`
	Status    string `json:"status"`
	CreatedAt int64  `json:"createdAt"`
}
type ticketWorkflow struct {
	Status    string           `json:"status"`
	Assignee  string           `json:"assignee"`
	Version   int64            `json:"version"`
	Staff     []string         `json:"staff"`
	Notes     []ticketNote     `json:"notes"`
	History   []ticketLink     `json:"history"`
	Purchases []ticketPurchase `json:"purchases"`
}

const eligibleStaff = ` FROM admin_user LEFT JOIN admin_role ar ON ar.username=admin_user.username WHERE enabled=1 AND (COALESCE(ar.role,'manager') IN ('support','manager') OR (? AND ar.role='finance'))`

func ticketRows[T any](rows *sql.Rows, scan func(*T) error) ([]T, error) {
	defer rows.Close()
	list := []T{}
	for rows.Next() {
		var v T
		if err := scan(&v); err != nil {
			return nil, err
		}
		list = append(list, v)
	}
	return list, rows.Err()
}
func ticketDetails(c ContactMessage, role string) (v ticketWorkflow, err error) {
	err = sqldbRead.QueryRow("SELECT "+ticketStatusExpr+","+ticketAssigneeExpr+",COALESCE((SELECT version FROM admin_ticket_workflow WHERE contact_id=contact.id),0) FROM contact WHERE id=?", c.ID).Scan(&v.Status, &v.Assignee, &v.Version)
	if err != nil {
		return
	}
	rows, err := sqldbRead.Query("SELECT admin_user.username"+eligibleStaff+" ORDER BY admin_user.username", c.OrderRelated)
	if err != nil {
		return
	}
	v.Staff, err = ticketRows(rows, func(name *string) error { return rows.Scan(name) })
	if err != nil {
		return
	}
	rows, err = sqldbRead.Query("SELECT author,body,created_at FROM admin_ticket_note WHERE contact_id=? ORDER BY created_at DESC,rowid DESC LIMIT 50", c.ID)
	if err != nil {
		return
	}
	v.Notes, err = ticketRows(rows, func(n *ticketNote) error { return rows.Scan(&n.Author, &n.Body, &n.CreatedAt) })
	if err != nil || c.senderHash == "" {
		return
	}
	query := "SELECT id,created_at," + orderRelatedExpr + " FROM contact WHERE archived_at IS NULL AND sender_hash=? AND id<>?"
	if role == "finance" {
		query += " AND " + orderRelatedExpr
	}
	rows, err = sqldbRead.Query(query+" ORDER BY created_at DESC LIMIT 10", c.senderHash, c.ID)
	if err != nil {
		return
	}
	v.History, err = ticketRows(rows, func(l *ticketLink) error { return rows.Scan(&l.ID, &l.CreatedAt, &l.Order) })
	if err != nil || role == "support" {
		return
	}
	rows, err = sqldbRead.Query(`SELECT COALESCE(o.code,''),p.status,p.created_at FROM payment_claim p LEFT JOIN paid_order o ON o.id=p.order_id WHERE p.sender_hash=? ORDER BY p.created_at DESC LIMIT 10`, c.senderHash)
	if err != nil {
		return
	}
	v.Purchases, err = ticketRows(rows, func(p *ticketPurchase) error { return rows.Scan(&p.Code, &p.Status, &p.CreatedAt) })
	return
}

func handleTicketWorkflow(w http.ResponseWriter, r *http.Request) {
	username, role := adminIdentity(r)
	if !ticketRole(role) {
		w.WriteHeader(404)
		return
	}
	if adminRateLimited(w, r, "admin-more") {
		return
	}
	var input struct {
		ID       string `json:"id"`
		Status   string `json:"status"`
		Assignee string `json:"assignee"`
		Version  *int64 `json:"version"`
		Note     string `json:"note"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384))
	if err := dec.Decode(&input); err != nil || input.ID == "" || input.Version == nil || *input.Version < 0 || utf16Len(input.Note) > 2000 ||
		(input.Status != "new" && input.Status != "in-progress" && input.Status != "waiting") {
		w.WriteHeader(400)
		return
	}
	tx, err := sqldb.BeginTx(r.Context(), nil)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	var closed, order bool
	var version int64
	err = tx.QueryRow("SELECT closed_at IS NOT NULL,"+orderRelatedExpr+",COALESCE((SELECT version FROM admin_ticket_workflow WHERE contact_id=contact.id),0) FROM contact WHERE id=? AND archived_at IS NULL", input.ID).Scan(&closed, &order, &version)
	if err == sql.ErrNoRows || role == "finance" && !order {
		w.WriteHeader(404)
		return
	}
	if err != nil {
		w.WriteHeader(500)
		return
	}
	if closed || version != *input.Version {
		w.WriteHeader(409)
		return
	}
	if input.Assignee != "" {
		var check int
		if err := tx.QueryRow("SELECT 1"+eligibleStaff+" AND admin_user.username=?", order, input.Assignee).Scan(&check); err != nil {
			w.WriteHeader(400)
			return
		}
	}
	_, err = tx.Exec(`INSERT INTO admin_ticket_workflow(contact_id,status,assignee,version) VALUES(?,?,?,1)
 ON CONFLICT(contact_id) DO UPDATE SET status=excluded.status,assignee=excluded.assignee,version=version+1`, input.ID, input.Status, input.Assignee)
	var note *ticketNote
	if text := strings.TrimSpace(input.Note); text != "" && err == nil {
		note = &ticketNote{username, text, nowMs()}
		_, err = tx.Exec("INSERT INTO admin_ticket_note(contact_id,author,body,created_at) VALUES(?,?,?,?)", input.ID, username, text, note.CreatedAt)
	}
	if err != nil || tx.Commit() != nil {
		w.WriteHeader(500)
		return
	}
	noStoreJSON(w, map[string]any{"version": version + 1, "note": note})
}

func ticketRole(role string) bool {
	return role == "owner" || role == "manager" || role == "support" || role == "finance"
}
