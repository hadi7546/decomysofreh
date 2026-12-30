package app

import (
	"database/sql"
)

// ── Contact / support replies ──────────────────────────────────────

type ContactMessage struct {
	TicketStatus string          `json:"ticketStatus,omitempty"`
	Assignee     string          `json:"assignee,omitempty"`
	Preview      *string         `json:"preview,omitempty"`
	ID           string          `json:"id"`
	Contact      string          `json:"contact"`
	Telegram     *string         `json:"telegram"`
	Message      string          `json:"message"`
	Read         int             `json:"read"`
	CreatedAt    int64           `json:"created_at"`
	Reply        *string         `json:"reply"`
	ReplyAt      *int64          `json:"reply_at"`
	CanReply     int             `json:"can_reply"`
	SenderID     *string         `json:"sender_id"`
	Username     *string         `json:"username"`
	Sofrehs      []LinkedSofreh  `json:"sofrehs"`
	Thread       []TicketMessage `json:"thread"`
	Closed       bool            `json:"closed"`
	Blocked      bool            `json:"blocked"`
	OrderRelated bool            `json:"order_related"`
	senderHash   string
	linkedID     *string
}

// LinkedSofreh is a sofreh tied to a support sender: created from the
// same browser (creator_hash matches the contact cookie hash) or owned
// by the session active when the message was sent.
type LinkedSofreh struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	Username  *string `json:"username"`
	CreatedAt int64   `json:"created_at"`
}

// orderRelatedExpr flags product-order tickets: a payment claim from the
// same browser, or order/payment wording in the ticket thread.
const orderRelatedExpr = `(EXISTS (SELECT 1 FROM payment_claim pc WHERE pc.sender_hash <> '' AND pc.sender_hash = contact.sender_hash)
 OR instr(contact.message, 'پرداخت') OR instr(contact.message, 'خرید') OR instr(contact.message, 'سفارش')
 OR instr(contact.message, 'دونیت') OR instr(contact.message, 'دارمت') OR instr(lower(contact.message), 'daramet')
 OR instr(contact.message, 'چیدنی خاص') OR instr(contact.message, 'آیتم پولی') OR instr(contact.message, 'لبو داغ')
 OR instr(contact.message, 'انار طلایی') OR instr(contact.message, 'قندون') OR instr(contact.message, 'گل و گلدون')
 OR instr(contact.message, 'چای کمرباریک') OR instr(contact.message, 'ظرف آجیل') OR instr(contact.message, 'لینک هدیه')
 OR instr(contact.message, 'گیفت') OR instr(lower(contact.message), 'yl-')
 OR EXISTS (SELECT 1 FROM contact_message om WHERE om.contact_id = contact.id AND (
   instr(om.message, 'پرداخت') OR instr(om.message, 'خرید') OR instr(om.message, 'سفارش')
   OR instr(om.message, 'دونیت') OR instr(om.message, 'دارمت') OR instr(lower(om.message), 'daramet')
   OR instr(om.message, 'چیدنی خاص') OR instr(om.message, 'آیتم پولی') OR instr(om.message, 'لبو داغ')
   OR instr(om.message, 'انار طلایی') OR instr(om.message, 'قندون') OR instr(om.message, 'گل و گلدون')
   OR instr(om.message, 'چای کمرباریک') OR instr(om.message, 'ظرف آجیل') OR instr(om.message, 'لینک هدیه')
   OR instr(om.message, 'گیفت') OR instr(lower(om.message), 'yl-'))))`

const contactCols = "id, contact, telegram, message, read, created_at, reply, reply_at, sender_hash IS NOT NULL AS can_reply, substr(sender_hash, 1, 8) AS sender_id, sender_hash, sofreh_id, closed_at IS NOT NULL AS closed, EXISTS (SELECT 1 FROM contact_block b WHERE (b.sender_hash IS NOT NULL AND b.sender_hash = contact.sender_hash) OR (b.username IS NOT NULL AND b.username IN (SELECT username FROM sofreh WHERE page = 0 AND username IS NOT NULL AND (creator_hash = contact.sender_hash OR id = contact.sofreh_id)))) AS blocked, " + orderRelatedExpr + " AS order_related"

func scanContact(scan func(...any) error) (ContactMessage, error) {
	var c ContactMessage
	var tg, reply, senderID, senderHash, linkedID sql.NullString
	var replyAt sql.NullInt64
	var closed, blocked, orderRelated int
	err := scan(&c.ID, &c.Contact, &tg, &c.Message, &c.Read, &c.CreatedAt, &reply, &replyAt, &c.CanReply, &senderID, &senderHash, &linkedID, &closed, &blocked, &orderRelated)
	c.Closed = closed != 0
	c.Blocked = blocked != 0
	c.OrderRelated = orderRelated != 0
	c.senderHash = senderHash.String
	c.linkedID = nullStr(linkedID)
	c.Sofrehs = []LinkedSofreh{}
	c.Telegram = nullStr(tg)
	// Short stable sender tag for the admin list: first 8 chars of the
	// hash only, never the full hash. Missing hash stays null.
	if senderID.Valid && senderID.String != "" {
		tag := "#" + senderID.String
		c.SenderID = &tag
	}
	c.Reply = nullStr(reply)
	c.ReplyAt = nullInt(replyAt)
	return c, err
}

// addContact: only the sender cookie hash is stored, never the token.
func addContact(contact string, telegram *string, message, senderHash string, sofrehID *string) string {
	id := newID()
	now := nowMs()
	_, _ = sqldb.Exec("INSERT INTO contact (id, contact, telegram, message, created_at, sender_hash, sofreh_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
		id, contact, telegram, message, now, senderHash, sofrehID)
	_, _ = sqldb.Exec("INSERT INTO contact_message (id, contact_id, sender, message, created_at) VALUES (?, ?, 'user', ?, ?)",
		newID(), id, message, now)
	return id
}

// TicketMessage is one chat bubble inside a support ticket.
type TicketMessage struct {
	ID        string `json:"id"`
	Sender    string `json:"sender"`
	Message   string `json:"message"`
	CreatedAt int64  `json:"created_at"`
}

// threadFor returns a ticket's chat messages, oldest first. Tickets from
// before threads existed were backfilled at startup, so this is the whole
// conversation.
func threadFor(contactID string) []TicketMessage {
	rows, err := sqldbRead.Query("SELECT id, sender, message, created_at FROM contact_message WHERE contact_id = ? ORDER BY created_at, rowid LIMIT 500", contactID)
	if err != nil {
		return []TicketMessage{}
	}
	defer rows.Close()
	out := []TicketMessage{}
	for rows.Next() {
		var m TicketMessage
		if rows.Scan(&m.ID, &m.Sender, &m.Message, &m.CreatedAt) == nil {
			out = append(out, m)
		}
	}
	return out
}

const (
	ticketMsgOK = iota
	ticketMsgNotFound
	ticketMsgClosed
)

// addTicketMessage appends a user follow-up to their own ticket only
// (sender_hash must match) and marks the ticket unread for admin.
// Closed tickets reject follow-ups until an admin reopens them.
func addTicketMessage(contactID, senderHash, message string) int {
	var owner sql.NullString
	var closedAt sql.NullInt64
	if err := sqldbRead.QueryRow("SELECT sender_hash, closed_at FROM contact WHERE id = ?", contactID).Scan(&owner, &closedAt); err != nil {
		return ticketMsgNotFound
	}
	if !owner.Valid || owner.String != senderHash {
		return ticketMsgNotFound
	}
	if closedAt.Valid {
		return ticketMsgClosed
	}
	now := nowMs()
	if _, err := sqldb.Exec("INSERT INTO contact_message (id, contact_id, sender, message, created_at) VALUES (?, ?, 'user', ?, ?)",
		newID(), contactID, message, now); err != nil {
		return ticketMsgNotFound
	}
	_, _ = sqldb.Exec("UPDATE contact SET read = 0, archived_at = NULL WHERE id = ?", contactID)
	return ticketMsgOK
}

// setTicketClosed closes or reopens one ticket conversation.
func setTicketClosed(id string, closed bool) bool {
	var res sql.Result
	var err error
	if closed {
		res, err = sqldb.Exec("UPDATE contact SET closed_at = ?, read = 1 WHERE id = ?", nowMs(), id)
	} else {
		res, err = sqldb.Exec("UPDATE contact SET closed_at = NULL WHERE id = ?", id)
	}
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n > 0
}

// linkedUsername resolves the username tied to a ticket sender: a sofreh
// created from the same browser, or the sofreh whose owner session was
// active when the ticket was sent.
func linkedUsername(senderHash string, sofrehID *string) *string {
	var username sql.NullString
	err := sqldbRead.QueryRow(
		"SELECT username FROM sofreh WHERE page = 0 AND username IS NOT NULL AND (creator_hash = ? OR id = ?) ORDER BY created_at DESC LIMIT 1",
		senderHash, sofrehID).Scan(&username)
	if err != nil || !username.Valid {
		return nil
	}
	return &username.String
}

// setSenderBlocked blocks or unblocks a ticket's sender from opening new
// tickets, by sender hash and by linked username when there is one.
func setSenderBlocked(id string, blocked bool) bool {
	var senderHash sql.NullString
	var sofrehID sql.NullString
	if err := sqldbRead.QueryRow("SELECT sender_hash, sofreh_id FROM contact WHERE id = ?", id).Scan(&senderHash, &sofrehID); err != nil {
		return false
	}
	username := linkedUsername(senderHash.String, nullStr(sofrehID))
	if !senderHash.Valid && username == nil {
		return false
	}
	if blocked {
		_, _ = sqldb.Exec("DELETE FROM contact_block WHERE (sender_hash IS NOT NULL AND sender_hash = ?) OR (username IS NOT NULL AND username = ?)", senderHash, username)
		_, err := sqldb.Exec("INSERT INTO contact_block (sender_hash, username, created_at) VALUES (?, ?, ?)", senderHash, username, nowMs())
		return err == nil
	}
	_, err := sqldb.Exec("DELETE FROM contact_block WHERE (sender_hash IS NOT NULL AND sender_hash = ?) OR (username IS NOT NULL AND username = ?)", senderHash, username)
	return err == nil
}

// ticketSenderBlocked reports whether this browser (or its linked
// username) is blocked from opening new tickets.
func ticketSenderBlocked(senderHash string, sofrehID *string) bool {
	var n int
	err := sqldbRead.QueryRow(`SELECT COUNT(*) FROM contact_block b
		WHERE (b.sender_hash IS NOT NULL AND b.sender_hash = ?)
		   OR (b.username IS NOT NULL AND b.username IN (
			SELECT username FROM sofreh WHERE page = 0 AND username IS NOT NULL AND (creator_hash = ? OR id = ?)))`,
		senderHash, senderHash, sofrehID).Scan(&n)
	return err == nil && n > 0
}

// linkContactSofrehs fills each message's sofrehs from the same-browser
// creator hash or the owner session captured at send time. Admin only;
// the full hash never leaves the server.
func linkContactSofrehs(list []ContactMessage) {
	for i := range list {
		c := &list[i]
		if c.senderHash == "" && c.linkedID == nil {
			continue
		}
		rows, err := sqldbRead.Query(
			"SELECT id, name, username, created_at FROM sofreh WHERE page = 0 AND (creator_hash = ? OR id = ?) ORDER BY created_at DESC LIMIT 5",
			c.senderHash, c.linkedID)
		if err != nil {
			continue
		}
		for rows.Next() {
			var s LinkedSofreh
			var username sql.NullString
			if rows.Scan(&s.ID, &s.Name, &username, &s.CreatedAt) == nil && !hidden[s.ID] {
				s.Username = nullStr(username)
				c.Sofrehs = append(c.Sofrehs, s)
				if c.Username == nil && s.Username != nil {
					c.Username = s.Username
				}
			}
		}
		rows.Close()
	}
}

// listContacts / moreContacts: newest first. limit/offset are float64 so
// the admin pagination params pass through untruncated like Node (spec
// §13) — a fractional value makes SQLite raise "datatype mismatch",
// which Node surfaces as a 500; the error is returned for the same reason.
func moreContacts(limit, offset float64) ([]ContactMessage, error) {
	rows, err := sqldbRead.Query("SELECT "+contactCols+" FROM contact WHERE archived_at IS NULL ORDER BY COALESCE((SELECT MAX(created_at) FROM contact_message WHERE contact_id = contact.id), created_at) DESC LIMIT ? OFFSET ?", limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ContactMessage{}
	for rows.Next() {
		c, err := scanContact(rows.Scan)
		if err != nil {
			continue
		}
		out = append(out, c)
	}
	linkContactSofrehs(out)
	for i := range out {
		out[i].Thread = threadFor(out[i].ID)
	}
	return out, rows.Err()
}

func listContacts(limit int) []ContactMessage {
	rows, _ := moreContacts(float64(limit), 0)
	return rows
}

type SenderContactMessage struct {
	ID        string          `json:"id"`
	Message   string          `json:"message"`
	Reply     *string         `json:"reply"`
	ReplyAt   *int64          `json:"reply_at"`
	CreatedAt int64           `json:"created_at"`
	Thread    []TicketMessage `json:"thread"`
	Closed    bool            `json:"closed"`
}

// contactMessagesForSender: the sender's own messages + admin replies,
// read back on the /about page. Old rows with NULL sender_hash can never
// be answered in-app.
func contactMessagesForSender(senderHash string, limit int) []SenderContactMessage {
	rows, err := sqldbRead.Query("SELECT id, message, reply, reply_at, created_at, closed_at IS NOT NULL FROM contact WHERE sender_hash = ? ORDER BY COALESCE((SELECT MAX(created_at) FROM contact_message WHERE contact_id = contact.id), created_at) DESC LIMIT ?", senderHash, limit)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := []SenderContactMessage{}
	for rows.Next() {
		var c SenderContactMessage
		var reply sql.NullString
		var replyAt sql.NullInt64
		var closed int
		if err := rows.Scan(&c.ID, &c.Message, &reply, &replyAt, &c.CreatedAt, &closed); err != nil {
			continue
		}
		c.Reply = nullStr(reply)
		c.ReplyAt = nullInt(replyAt)
		c.Closed = closed != 0
		out = append(out, c)
	}
	rows.Close()
	for i := range out {
		out[i].Thread = threadFor(out[i].ID)
	}
	return out
}

// replyContact sets (or clears, reply=nil) the admin reply, only where the
// sender can read it back (sender_hash present); marks the message read
// either way. Returns whether a row was updated.
func replyContact(id string, reply *string) bool {
	var replyAt *int64
	if reply != nil {
		now := nowMs()
		replyAt = &now
	}
	res, err := sqldb.Exec("UPDATE contact SET reply = ?, reply_at = ?, read = 1 WHERE id = ? AND sender_hash IS NOT NULL", reply, replyAt, id)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	if n > 0 && reply != nil {
		_, _ = sqldb.Exec("INSERT INTO contact_message (id, contact_id, sender, message, created_at) VALUES (?, ?, 'admin', ?, ?)",
			newID(), id, *reply, *replyAt)
	}
	return n > 0
}

func setContactRead(id string, read bool) {
	v := 0
	if read {
		v = 1
	}
	_, _ = sqldb.Exec("UPDATE contact SET read = ? WHERE id = ?", v, id)
}

func markAllContactsRead(orders bool) {
	cond := "NOT (" + orderRelatedExpr + ")"
	if orders {
		cond = "(" + orderRelatedExpr + ")"
	}
	_, _ = sqldb.Exec("UPDATE contact SET read = 1 WHERE read = 0 AND archived_at IS NULL AND " + cond)
}
