package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

func TestReport1405(t *testing.T) {
	setupTicketTest(t)
	today := dayStart(time.Date(2026, 12, 11, 0, 0, 0, 0, time.UTC).UnixMilli())
	now := today + time.Hour.Milliseconds()/2
	_, err := sqldb.Exec(`INSERT INTO sofreh (id,owner_salt,owner_hash,name,design,created_at,group_id,page,username) VALUES
 ('a','s','h','a','toranj',?,'a',0,'hadi'),
 ('b','s','h','a','toranj',?,'a',1,NULL),
 ('c','s','h','c','toranj',?,'c',0,'tara_mas'),
 ('d','s','h','d','toranj',?,NULL,0,NULL),
 ('e','s','h','e','toranj',?,NULL,0,NULL)`,
		today-1, today, today, today-2*dayMs, today-dayMs)
	if err != nil {
		t.Fatal(err)
	}
	_, err = sqldb.Exec(`INSERT INTO item (id,sofreh_id,kind,x,y,guest,message,created_at) VALUES
 ('1','a','x',0,0,'','',?),('2','b','x',0,0,'','',?),('3','b','x',0,0,'','',?)`, today-1, today, now)
	if err != nil {
		t.Fatal(err)
	}

	got, err := loadReportLive(now)
	want := reportLive{TotalSofrehs: 4, TotalItems: 3, SofrehsToday: 1, ItemsToday: 2, SofrehsLastHour: 2, ItemsLastHour: 3, SofrehsYesterday: 2, YesterdayWithItemsToday: 1}
	for i := int64(1); i <= 48; i++ {
		count := int64(1)
		if i > 24 {
			count = 2
		}
		if i == 48 {
			count = 3
		}
		want.Series = append(want.Series, [2]int64{today - 2*dayMs + i*time.Hour.Milliseconds() - 1, count})
	}
	want.Series = append(want.Series, [2]int64{now, 4})
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("live = %+v, err = %v", got, err)
	}

	for _, tc := range []struct {
		name, cookie, token string
		status              int
	}{
		{"anonymous", ownerCookie, "", 403},
		{"other public viewer", ownerCookie, newSession("c"), 403},
		{"named owner", ownerCookie, newSession("a"), 403},
		{"owner continuation", ownerCookie, newSession("b"), 403},
		{"invalid admin", adminCookie, "invalid", 403},
		{"admin", adminCookie, newAdminSession(), 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest("GET", "/api/report-1405", nil)
			if tc.token != "" {
				r.AddCookie(&http.Cookie{Name: tc.cookie, Value: tc.token})
			}
			w := httptest.NewRecorder()
			handleReport1405(w, r)
			if w.Code != tc.status || w.Header().Get("Cache-Control") != "private, no-store" {
				t.Fatalf("response = %d %v", w.Code, w.Header())
			}
			if tc.status != 200 {
				return
			}
			var result struct {
				Sections []reportSection
				Live     *reportLive
			}
			if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil || result.Live == nil || result.Sections == nil || len(result.Sections) != 0 {
				t.Fatalf("response = %s", w.Body)
			}
		})
	}
	if err := os.WriteFile(filepath.Join(dataDir, "report-1405.json"), []byte(`[{"title":"test","body":["a","b"],"chart":[[9,1]]}]`), 0600); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("GET", "/api/report-1405", nil)
	r.AddCookie(&http.Cookie{Name: adminCookie, Value: newAdminSession()})
	w := httptest.NewRecorder()
	handleReport1405(w, r)
	var result reportContent
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil || result.Timeline == nil || len(result.Timeline) != 0 || !reflect.DeepEqual(result.Sections, []reportSection{{"test", []string{"a", "b"}, [][2]float64{{9, 1}}}}) {
		t.Fatalf("response = %s", w.Body)
	}

	data := `{"sections":[{"title":"test","body":["a"]}],"timeline":[{"date":"2026-12-09","title":"event","body":"body","tag":"tag"}]}`
	if err := os.WriteFile(filepath.Join(dataDir, "report-1405.json"), []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
	w = httptest.NewRecorder()
	handleReport1405(w, r)
	var content reportContent
	if err := json.Unmarshal(w.Body.Bytes(), &content); err != nil || !reflect.DeepEqual(content, reportContent{Sections: []reportSection{{"test", []string{"a"}, nil}}, Timeline: []reportEvent{{"2026-12-09", "event", "body", "tag"}}}) {
		t.Fatalf("response = %s", w.Body)
	}
}
