package app

import (
	"testing"
)

func TestDashboardQueues(t *testing.T) {
	setupTicketTest(t)
	today := dayStart(nowMs())
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := sqldb.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO contact (id,contact,message,read,created_at,closed_at,archived_at,reply) VALUES
 ('new','','سلام',1,0,NULL,NULL,NULL),
 ('answered','','سلام',0,0,NULL,NULL,'پاسخ'),
 ('closed','','سلام',0,0,1,NULL,NULL),
 ('order','','خرید',0,0,NULL,NULL,NULL),
 ('hidden','','سفارش',0,0,NULL,1,NULL)`)
	exec(`INSERT INTO payment_claim(id,token_hash,email,created_at) VALUES('claim','hash','mail',0)`)
	for _, status := range []string{"pending", "claimed", "expired", "rejected", "refunded", "verified", "used"} {
		at := today
		if status == "used" {
			at--
		}
		exec(`INSERT INTO paid_order(id,code,token_hash,sofreh_id,group_id,kind,amount,guest_hash,status,created_at) VALUES(?,?,'hash','s','s','gift',100,'g',?,?)`, status, status, status, at)
	}
	exec(`INSERT INTO sofreh(id,owner_salt,owner_hash,name,design,created_at,group_id,page) VALUES('s','','','','',0,'s',0),('p','','','','',0,'s',1)`)
	exec(`INSERT INTO item(id,sofreh_id,kind,x,y,guest,message,created_at,reported) VALUES ('a','s','gift',0,0,'','',0,1), ('b','p','gift',0,0,'','',0,1)`)
	q := dashboardTasks(today)
	if q == nil || q.Unanswered != 1 || q.Orders != 1 || q.Claims != 1 || q.Pending != 2 || q.Failed != 3 || q.Reported != 1 || q.Today != 100 || q.Yesterday != 100 {
		t.Fatalf("unexpected queues: %+v", q)
	}
}

func TestDashboardAnalystProjection(t *testing.T) {
	rates := AdminRates{Count: 7, MaxSofrehs: 20, Unread: 2, UnreadOrders: 3, Tasks: &DashboardTasks{Claims: 1}}
	agg := map[string]any{"top": "secret", "recent": "secret", "topGuests": "secret", "referrals": "secret", "server": "secret", "storage": "secret", "slug": "secret", "totalGuests": 3}
	props := analystSummaryProps(agg, 11, AdminStats{MaxSofrehs: 20, Unread: 2, Contacts: 3}, rates)
	for key := range agg {
		if _, ok := props[key]; ok && key != "totalGuests" {
			t.Fatalf("analyst received %s", key)
		}
	}
	if props["totalGuests"] != 3 || props["rates"] != (AdminRates{Count: 7}) || props["stats"] != (AdminStats{}) {
		t.Fatalf("unexpected projection %+v", props)
	}
	if ratesForRole(rates, "manager") != rates || rates.Tasks.Claims != 1 {
		t.Fatal("projection changed shared dashboard")
	}
}
