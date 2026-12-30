package app

import (
	"net/http/httptest"
	"strconv"
	"testing"
)

func TestAdminSearchPages(t *testing.T) {
	setupAccessTest(t)
	if _, err := sqldb.Exec(`INSERT INTO sofreh(id,owner_salt,owner_hash,name,design,created_at,group_id,page,username) VALUES('s','','','test','',0,'s',0,'boardname');
 INSERT INTO item(id,sofreh_id,kind,x,y,guest,message,created_at,reported) VALUES ('a','s','gift',0,0,'','',0,1)`); err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{"", "s", "@boardname"} {
		if n, _, err := searchSofrehs(q, "reported", false, 30, 0); err != nil || n != 1 {
			t.Fatalf("%q %v %d", q, err, n)
		}
	}
	for i := 0; i < 10; i++ {
		id := "code" + strconv.Itoa(i)
		if _, err := sqldb.Exec(`INSERT INTO paid_order(id,code,token_hash,sofreh_id,group_id,kind,amount,guest_hash,status,created_at) VALUES(?,?,'hash','s','s','gift',100,'g','pending',1)`, id, id); err != nil {
			t.Fatal(err)
		}
	}
	for q, want := range map[string]int{"": 10, "page=1&filter=pending": 2, "page=0&filter=failed": 0, "page=0&q=code۵": 1, "page=0&q=test": 8} {
		rows, _, _, err := listPaidActivity(httptest.NewRequest("GET", "/?"+q, nil))
		if err != nil || len(rows) != want {
			t.Fatalf("%q %v %d", q, err, len(rows))
		}
	}
}
