package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Use the migrated SQLite schema and production queries. A reported item still
// counts in the moderation panel but must not inflate the referral gift count.
func seedAdminChains(t *testing.T) {
	t.Helper()
	setupTicketTest(t)
	_, err := sqldb.Exec(`
 INSERT INTO sofreh (id,group_id,page,name,design,created_at,owner_salt,owner_hash,pub_key,creator_hash,username,referrer_id) VALUES
 ('root','root',0,'یلدا%_','toranj',100,'s','h','key','creator','creator',NULL),
 ('next','root',1,'یلدا%_','toranj',200,'s','h','key','creator',NULL,NULL),
 ('child','child',0,'یلدا جان','lori',300,'s','h','key','creator',NULL,'root'),
 ('legacy',NULL,0,'قدیمی','lori',400,'s','h',NULL,NULL,NULL,NULL);
 INSERT INTO item (id,sofreh_id,kind,x,y,guest,message,created_at,reported,file_stored) VALUES
 ('one','root','pomegranate',0.1,0.2,'guest-private','letter-private',110,0,'file-private'),
 ('two','next','pomegranate',0.4,0.2,'guest-private','letter-private',220,0,'other-private'),
 ('flagged','next','pomegranate',0.6,0.2,'guest-private','letter-private',230,1,NULL),
 ('old','legacy','pomegranate',0.5,0.8,'guest-private','letter-private',410,0,NULL);`)
	if err != nil {
		t.Fatal(err)
	}
}

func TestAdminLogicalChainReports(t *testing.T) {
	seedAdminChains(t)
	extra := adminExtraStats()
	if extra.EmptySofrehs != 1 || extra.LegacySofrehs != 1 || extra.E2ESofrehs != 2 || extra.SofrehsWithFiles != 1 || extra.UsersTotal != 1 || extra.UsersWithUsername != 1 {
		t.Fatalf("summary double-counted pages, attachments or creators: %+v", extra)
	}
	recent := recentSofrehs(10)
	if len(recent) != 3 || recent[0].ID != "legacy" || recent[1].ID != "child" || recent[2].ID != "next" || recent[2].CreatedAt != 100 || recent[2].Last != 230 {
		t.Fatalf("recent chains: %+v", recent)
	}
	top := topSofrehs(1)
	if len(top) != 1 || top[0].ID != "next" || top[0].Pages != 2 || top[0].Items != 3 {
		t.Fatalf("top chain: %+v", top)
	}
	for _, q := range []string{"%", "_", "یلدا%_"} {
		total, rows, err := searchSofrehs(q, "all", false, 10, 0)
		if err != nil || total != 1 || len(rows) != 1 || rows[0].ID != "next" || rows[0].Items != 3 {
			t.Fatalf("literal search %q: total=%d rows=%+v err=%v", q, total, rows, err)
		}
	}
}

func TestAdminReferralGraphPrivacy(t *testing.T) {
	seedAdminChains(t)
	referralGraphCache = swrCache[[]ReferralNode]{}
	t.Cleanup(func() { referralGraphCache = swrCache[[]ReferralNode]{} })
	if got := resolveReferrer("next"); got == nil || *got != "root" {
		t.Fatalf("continuation must resolve to root, got %v", got)
	}
	for _, value := range []any{nil, 123, "", "unknown", strings.Repeat("x", 65)} {
		if got := resolveReferrer(value); got != nil {
			t.Errorf("unexpected referral for %v: %s", value, *got)
		}
	}
	stats := referralStats(1)
	if stats.Total != 3 || stats.Direct != 2 || stats.Referred != 1 || len(stats.Top) != 1 || stats.Top[0].ID != "root" || stats.Top[0].N != 1 {
		t.Fatalf("referral split: %+v", stats)
	}
	get := func(token string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "/api/admin/referral-graph", nil)
		if token != "" {
			req.AddCookie(&http.Cookie{Name: adminCookie, Value: token})
		}
		w := httptest.NewRecorder()
		handleAdminReferralGraph(w, req)
		return w
	}
	token := newAdminSession()
	w := get(token)
	if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("graph status=%d headers=%v", w.Code, w.Header())
	}
	var graph struct {
		Nodes []ReferralNode `json:"nodes"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &graph); err != nil {
		t.Fatal(err)
	}
	nodes := graph.Nodes
	if len(nodes) != 3 || nodes[0].ID != "root" || nodes[0].Gifts != 2 || nodes[1].ID != "child" || nodes[1].ReferrerID == nil || *nodes[1].ReferrerID != "root" || nodes[2].ID != "legacy" {
		t.Fatalf("graph: %+v", nodes)
	}
	if strings.Contains(w.Body.String(), "-private") {
		t.Fatal("graph exposed private item data")
	}
	// Ensure even a warm cache cannot bypass session checks.
	newAdminSession()
	for _, invalid := range []string{"", token} {
		if got := get(invalid); got.Code != 404 || got.Body.Len() != 0 {
			t.Errorf("unauthorized graph: status=%d bytes=%d", got.Code, got.Body.Len())
		}
	}
}
