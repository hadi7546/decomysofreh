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

// Snow slots in a group campaign claim as normal snow gift links and
// redeeming one activates snow on the chosen sofreh.
func TestGroupGiftSnowSlotClaimAndRedeem(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	ensureGroupGiftSchema()
	ensureGiftSchema()
	if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('s1','s','h','هادی','toranj',1,'s1',0)"); err != nil {
		t.Fatal(err)
	}

	create := httptest.NewRequest("POST", "/api/admin/group-gifts", strings.NewReader(`{"title":"برفی","items":{"snow":2}}`))
	create.AddCookie(&http.Cookie{Name: adminCookie, Value: newAdminSession()})
	rec := httptest.NewRecorder()
	handleAdminGroupGiftCreate(rec, create)
	if rec.Code != 200 {
		t.Fatalf("create snow campaign = %d %s", rec.Code, rec.Body.String())
	}
	campaigns := listGroupGiftCampaigns()
	if len(campaigns) != 1 || campaigns[0].Total != 2 || campaigns[0].Kinds[snowKind] != 2 {
		t.Fatalf("campaigns = %+v", campaigns)
	}

	claim := httptest.NewRequest("POST", "/api/group-gift/"+campaigns[0].Code+"/claim", strings.NewReader(""))
	claim.SetPathValue("code", campaigns[0].Code)
	claim.AddCookie(&http.Cookie{Name: guestCookie, Value: strings.Repeat("d", 32)})
	rec = httptest.NewRecorder()
	handleGroupGiftClaim(rec, claim)
	var claimed map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &claimed)
	if rec.Code != 200 || claimed["kind"] != snowKind || claimed["giftLink"] == "" {
		t.Fatalf("claim snow = %d %+v", rec.Code, claimed)
	}
	token := strings.TrimPrefix(claimed["giftLink"].(string), "/gift/")
	if g := lookupGift(token); g == nil || g.Kind != snowKind || g.Status != "open" {
		t.Fatalf("snow gift lookup = %+v", g)
	}

	redeem := httptest.NewRequest("POST", "/api/gift/"+token+"/redeem", strings.NewReader(`{"sofrehId":"s1"}`))
	redeem.SetPathValue("token", token)
	rec = httptest.NewRecorder()
	handleGiftRedeem(rec, redeem)
	if rec.Code != 200 {
		t.Fatalf("redeem snow = %d %s", rec.Code, rec.Body.String())
	}
	var paid, enabled int
	if err := sqldbRead.QueryRow("SELECT snow_paid, snow_enabled FROM sofreh WHERE id='s1'").Scan(&paid, &enabled); err != nil || paid != 1 || enabled != 1 {
		t.Fatalf("snow flags = %d %d %v", paid, enabled, err)
	}
}
