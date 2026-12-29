package app

import (
	"encoding/json"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestTrackerProxyPrivacy(t *testing.T) {
	var calls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		for _, field := range []string{"Cookie", "Authorization", "Referer", "X-Real-IP"} {
			if r.Header.Get(field) != "" {
				t.Errorf("%s crossed the analytics boundary", field)
			}
		}
		if r.Header.Get("X-Forwarded-For") != "192.0.2.8" || r.Header.Get("Accept-Language") != "fa" {
			t.Error("unexpected forwarding headers")
		}
		w.Header().Set("Set-Cookie", "tracking=test")
		switch r.URL.Path {
		case "/script.js":
			io.WriteString(w, "/* tracker */")
		case "/api/send":
			b, err := io.ReadAll(r.Body)
			if err != nil || string(b) != `{"type":"event"}` {
				t.Error("event body changed")
			}
			w.WriteHeader(http.StatusAccepted)
			io.WriteString(w, "accepted")
		default:
			t.Errorf("unexpected path %s", r.URL.Path)
		}
	}))
	defer upstream.Close()
	oldURL, body, typ, at, filled := umamiURL, umamiScriptCacheBody, umamiScriptCacheType, umamiScriptCacheAt, umamiScriptCacheFilled
	defer func() {
		umamiURL, umamiScriptCacheBody, umamiScriptCacheType, umamiScriptCacheAt, umamiScriptCacheFilled = oldURL, body, typ, at, filled
	}()
	umamiURL, umamiScriptCacheFilled = upstream.URL, false
	for _, tc := range []struct {
		method, path string
		handler      http.HandlerFunc
		code         int
		want         string
	}{
		{"GET", "/stats/script.js", handleUmamiScript, 200, "/* tracker */"},
		{"POST", "/stats/api/send", handleUmamiSend, 202, "accepted"},
	} {
		r := httptest.NewRequest(tc.method, tc.path, strings.NewReader(`{"type":"event"}`))
		r.Header.Set("Cookie", "owner=private")
		r.Header.Set("Authorization", "Bearer private")
		r.Header.Set("Referer", "https://example.test/s/private/owner")
		r.Header.Set("X-Real-IP", "192.0.2.8")
		r.Header.Set("X-Forwarded-For", "192.0.2.99")
		r.Header.Set("Accept-Language", "fa")
		w := httptest.NewRecorder()
		tc.handler(w, r)
		if w.Code != tc.code || w.Body.String() != tc.want || w.Header().Get("Set-Cookie") != "" {
			t.Errorf("%s: unexpected proxy response %d %q", tc.path, w.Code, w.Body.String())
		}
	}
	if calls.Load() != 2 {
		t.Errorf("got %d upstream calls", calls.Load())
	}
}

func TestAdminAnalyticsRangesAndOutage(t *testing.T) {
	setupTicketTest(t)
	var mints, requests atomic.Int32
	var offline atomic.Bool
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if offline.Load() {
			w.WriteHeader(503)
			return
		}
		if r.URL.Path == "/api/share/test" {
			mints.Add(1)
			io.WriteString(w, `{"token":"fixture"}`)
			return
		}
		if r.Header.Get("X-Umami-Share-Token") != "fixture" {
			t.Error("missing share token")
		}
		switch r.URL.Path {
		case "/api/websites/site/stats":
			io.WriteString(w, `{"pageviews":9,"visits":4,"bounces":1,"totaltime":80,"comparison":{"pageviews":5}}`)
		case "/api/websites/site/pageviews":
			io.WriteString(w, `{"pageviews":[],"sessions":[]}`)
		case "/api/websites/site/metrics":
			io.WriteString(w, "[]")
		case "/api/websites/site/active":
			io.WriteString(w, `{"visitors":2}`)
		default:
			t.Errorf("unexpected path %s", r.URL.Path)
		}
	}))
	defer upstream.Close()
	url, slug, site := umamiURL, umamiShareSlug, umamiWebsiteID
	token, at, cache := umamiTokenCached, umamiTokenCachedAt, umamiStatsCache
	defer func() {
		umamiURL, umamiShareSlug, umamiWebsiteID = url, slug, site
		umamiTokenCached, umamiTokenCachedAt, umamiStatsCache = token, at, cache
	}()
	umamiURL, umamiShareSlug, umamiWebsiteID = upstream.URL, "test", "site"
	umamiTokenCached = ""
	umamiStatsCache = maps.Clone(cache)
	clear(umamiStatsCache)
	session := newAdminSession()
	get := func(period string, auth bool) *umamiStatsData {
		t.Helper()
		r := httptest.NewRequest("GET", "/api/admin/umami?range="+period, nil)
		if auth {
			r.AddCookie(&http.Cookie{Name: adminCookie, Value: session})
		}
		w := httptest.NewRecorder()
		handleAdminUmami(w, r)
		if !auth {
			if w.Code != 404 || requests.Load() != 0 {
				t.Fatal("unauthenticated analytics request was not rejected locally")
			}
			return nil
		}
		if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("unexpected analytics response: %d", w.Code)
		}
		var result struct{ Data *umamiStatsData }
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result.Data
	}
	get("7", false)
	today := get("invalid", true)
	if today == nil || today.Range != "today" || today.BounceRate != 25 || today.AvgTime != 20 || today.Prev.Pageviews != 5 || today.Active == nil || *today.Active != 2 {
		t.Fatalf("bad stats: %+v", today)
	}
	n := requests.Load()
	if get("today", true) == nil || requests.Load() != n {
		t.Fatal("cache miss for normalized range")
	}
	week := get("7", true)
	if week == nil || len(week.Series) != 7 || mints.Load() != 1 {
		t.Fatalf("unexpected week or token count: %+v, %d", week, mints.Load())
	}
	for i, p := range week.Series {
		if p.T != week.Series[0].T+int64(i)*dayMs || p.Pageviews != 0 || p.Visitors != 0 {
			t.Fatalf("bucket %d: %+v", i, p)
		}
	}
	offline.Store(true)
	hit := umamiStatsCache["7"]
	hit.at = 0
	umamiStatsCache["7"] = hit
	n = requests.Load()
	if stale := get("7", true); stale == nil || stale.Pageviews != 9 || requests.Load() == n {
		t.Fatal("failed refresh should preserve last good data")
	}
	if cold := get("30", true); cold != nil {
		t.Errorf("uncached range leaked data during outage: %+v", cold)
	}
}
