package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGroupGiftClaimCapacityAndRepeat(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	ensureGroupGiftSchema()
	if _, err := sqldb.Exec("INSERT INTO group_gift_campaign (id,code,title,created_at) VALUES ('c1','code1','تست',1)"); err != nil {
		t.Fatal(err)
	}
	for i, kind := range []string{"chocolate", "pinecone"} {
		if _, err := sqldb.Exec("INSERT INTO group_gift_slot (id,campaign_id,kind) VALUES (?,?,?)", string(rune('a'+i)), "c1", kind); err != nil {
			t.Fatal(err)
		}
	}
	claim := func(guest string) (int, map[string]any) {
		r := httptest.NewRequest("POST", "/api/group-gift/code1/claim", strings.NewReader(""))
		r.SetPathValue("code", "code1")
		r.AddCookie(&http.Cookie{Name: guestCookie, Value: guest})
		w := httptest.NewRecorder()
		handleGroupGiftClaim(w, r)
		var d map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &d)
		return w.Code, d
	}
	g1 := strings.Repeat("a", 32)
	g2 := strings.Repeat("b", 32)
	g3 := strings.Repeat("c", 32)
	code, first := claim(g1)
	if code != 200 || first["giftLink"] == "" || first["remaining"].(float64) != 1 {
		t.Fatalf("first = %d %+v", code, first)
	}
	code, again := claim(g1)
	if code != 200 || again["giftLink"] != first["giftLink"] || again["remaining"].(float64) != 1 {
		t.Fatalf("repeat = %d %+v", code, again)
	}
	if code, second := claim(g2); code != 200 || second["remaining"].(float64) != 0 {
		t.Fatalf("second = %d %+v", code, second)
	}
	if code, _ := claim(g3); code != 409 {
		t.Fatalf("over capacity = %d", code)
	}
	campaigns := listGroupGiftCampaigns()
	if len(campaigns) != 1 || campaigns[0].Total != 2 || campaigns[0].Claimed != 2 || campaigns[0].Remaining != 0 || campaigns[0].Kinds["pinecone"] != 1 {
		t.Fatal(campaigns)
	}
	token := strings.TrimPrefix(first["giftLink"].(string), "/gift/")
	if g := lookupGift(token); g == nil || g.Status != "open" {
		t.Fatalf("gift link lookup = %+v", g)
	}
}
