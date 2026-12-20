package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

// Serve the fake agent in memory so these tests require no listening sockets.
type fakePanelTransport http.HandlerFunc

func (handler fakePanelTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	defer req.Body.Close()
	w := httptest.NewRecorder()
	handler(w, req)
	return w.Result(), nil
}

func installFakePanel(t *testing.T, handler http.HandlerFunc) {
	t.Helper()
	t.Setenv("DARAMET_PANEL_BASE_URL", "https://panel.invalid")
	original := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = original })
	http.DefaultTransport = fakePanelTransport(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Host != "panel.invalid" {
			t.Error("panel base URL override ignored")
		}
		handler(w, r)
	})
}

func runPlusSync(t *testing.T, admin bool, status int) []byte {
	t.Helper()
	mux := http.NewServeMux()
	registerPlusSalesRoutes(mux)
	const path = "/api/admin/plus-sales/sync"
	req := httptest.NewRequest("POST", path, nil)
	if admin {
		req = adminReq("POST", path, "")
	}
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, req)
	if strings.Contains(w.Body.String(), "fake-secret") {
		t.Fatal("leaked panel data")
	}
	if w.Code != status {
		t.Fatalf("got %d %s, want %d", w.Code, w.Body, status)
	}
	return w.Body.Bytes()
}

func TestPlusSyncPages(t *testing.T) {
	setupTicketTest(t)
	var calls atomic.Int32
	installFakePanel(t, func(w http.ResponseWriter, r *http.Request) {
		page := int((calls.Add(1)-1)%2 + 1)
		if r.Method != "POST" || r.URL.Path != "/core/agent.php" || r.Header.Get("Content-Type") != "application/json" {
			t.Error("unexpected panel request")
		}
		if r.Header.Get("Cookie") != "acct=fake-secret" || r.Header.Get("Authorization") != "fake-secret" {
			t.Error("missing panel auth")
		}
		var body struct {
			Rule string
			Data map[string]any
		}
		if json.NewDecoder(r.Body).Decode(&body) != nil || body.Rule != "getSellsPage" || len(body.Data) != 4 || body.Data["page"] != float64(page) || body.Data["period"] != "all" || body.Data["product"] != "all" || body.Data["query"] != nil {
			t.Error("wrong page request")
		}
		if page == 1 {
			fmt.Fprint(w, `{"total_records":5,"per_page":3,"items":[{"ref_id":9007199254740993,"buyer_email":"a@example.com","product_id":"EJK-827","payment_time":1797800000,"amount":50000},{"amount":1,"buyer_email":"x"},{"ref_id":"x","amount":1}]}`)
		} else {
			fmt.Fprint(w, `{"total_records":5,"per_page":3,"items":[{"ref_id":"0123","buyer_email":"b@example.com","amount":10},{"ref_id":"bad","buyer_email":"x","amount":0}]}`)
		}
	})
	t.Setenv("DARAMET_PANEL_ACCT", "fake-secret")
	for _, want := range []float64{2, 0} {
		raw := runPlusSync(t, true, 200)
		var got map[string]any
		if json.Unmarshal(raw, &got) != nil || got["ok"] != true || got["fetched"] != 5.0 || got["imported"] != want || got["skipped"] != 3.0 || got["matched"] != 0.0 || got["claimsApproved"] != 0.0 {
			t.Fatalf("unexpected counts %s", raw)
		}
	}
	if calls.Load() != 4 {
		t.Fatal("wrong page count")
	}
	var count int
	err := sqldbRead.QueryRow(`SELECT count(*) FROM plus_sale WHERE (daramet_ref='9007199254740993' AND product_id='EJK-827' AND amount=50000 AND purchased_at=1797800000000 AND buyer_email_hash=?) OR daramet_ref='0123'`, emailHash("a@example.com")).Scan(&count)
	if err != nil || count != 2 {
		t.Fatalf("mapped rows %d: %v", count, err)
	}
}

func TestPlusSyncErrors(t *testing.T) {
	setupTicketTest(t)
	for _, tc := range []struct {
		name     string
		admin    bool
		acct     string
		upstream int
		body     string
		want     int
	}{
		{"anonymous", false, "fake-secret", 0, "", 404},
		{"missing", true, "", 0, "", 503},
		{"unauthorized", true, "fake-secret", 401, "fake-secret", 502},
		{"html", true, "fake-secret", 200, "<html>fake-secret", 502},
		{"missing items", true, "fake-secret", 200, `{"total_records":0}`, 502},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var called atomic.Bool
			installFakePanel(t, func(w http.ResponseWriter, r *http.Request) {
				called.Store(true)
				if tc.upstream == 0 {
					return
				}
				w.WriteHeader(tc.upstream)
				fmt.Fprint(w, tc.body)
			})
			t.Setenv("DARAMET_PANEL_ACCT", tc.acct)
			runPlusSync(t, tc.admin, tc.want)
			if called.Load() != (tc.upstream != 0) {
				t.Error("unexpected panel call state")
			}
		})
	}
}
