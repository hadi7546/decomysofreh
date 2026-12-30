package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func policyRequest(t *testing.T, mux http.Handler, token, method, path, body string, want int) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	r.AddCookie(&http.Cookie{Name: adminCookie, Value: token})
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	if w.Code != want {
		t.Fatalf("%s %s: got %d want %d", method, path, w.Code, want)
	}
	return w
}

func TestAdminPolicyRouter(t *testing.T) {
	setupAccessTest(t)
	mux := newServerMux()
	oldSlug := umamiShareSlug
	umamiShareSlug = ""
	t.Cleanup(func() { umamiShareSlug = oldSlug })
	for _, tc := range []struct {
		username, role  string
		allowed, denied []string
	}{
		{"staff1", "", []string{"users"}, []string{"accounts", "sessions", "audit"}},
		{"staff2", "support", []string{"inbox"}, []string{"users", "data", "paid-orders", "accounts", "plus-sales", "%61ccounts"}},
		{"staff3", "finance", []string{"inbox?order=1", "payment-claims"}, []string{"accounts", "inbox", "data", "users"}},
		{"staff4", "analyst", []string{"umami"}, []string{"users", "accounts", "data", "inbox", "payment-claims", "lookup"}},
	} {
		t.Run(tc.username, func(t *testing.T) {
			if _, err := sqldb.Exec("INSERT INTO admin_user(username,password_hash,created_at) VALUES(?,'test',1)", tc.username); err != nil {
				t.Fatal(err)
			}
			if tc.role != "" {
				if _, err := sqldb.Exec("INSERT INTO admin_role(username,role) VALUES(?,?)", tc.username, tc.role); err != nil {
					t.Fatal(err)
				}
			}
			token := newAdminSessionFor(tc.username)
			for _, route := range tc.allowed {
				policyRequest(t, mux, token, "GET", "/api/admin/"+route, "", 200)
			}
			for _, route := range tc.denied {
				w := policyRequest(t, mux, token, "GET", "/api/admin/"+route, "", 404)
				if w.Body.Len() != 0 {
					t.Fatal("denial must have empty body")
				}
			}
			policyRequest(t, mux, token, "POST", "/api/admin/accounts", "{}", 404)
			if tc.role != "" {
				policyRequest(t, mux, token, "POST", "/api/admin/video", `{"enabled":false}`, 404)
				policyRequest(t, mux, token, "GET", "/api/page/admin/settings", "", 404)
				req := httptest.NewRequest("GET", "/api/sofreh/test/mine", nil)
				req.AddCookie(&http.Cookie{Name: adminCookie, Value: token})
				if adminSignedIn(req) || canViewPublicPage(req) {
					t.Error("restricted role inherited a public bypass")
				}
			}
			if tc.role == "finance" {
				id := addContact("", nil, "ordinary request", "user", nil)
				policyRequest(t, mux, token, "POST", "/api/admin/contact-reply", `{"id":"`+id+`","reply":"test"}`, 404)
				policyRequest(t, mux, token, "POST", "/api/admin/read", `{"all":true}`, 404)
				policyRequest(t, mux, token, "GET", "/api/page/admin/contacts", "", 404)
			}
		})
	}
}

func TestAdminPolicyLifecycle(t *testing.T) {
	setupAccessTest(t)
	mux := newServerMux()
	old := adminPwHash
	t.Cleanup(func() { adminPwHash = old })
	hash, err := hashAdminPassword("fixture-password")
	if err != nil {
		t.Fatal(err)
	}
	adminPwHash = hash
	owner := newAdminSession()
	const accounts = "/api/admin/accounts"
	const sessions = "/api/admin/sessions"
	const create = `{"username":"clerk","role":"support","password":"fixture-secret","confirmPassword":"fixture-password"}`
	policyRequest(t, mux, owner, "POST", accounts, strings.Replace(create, "fixture-password", "wrong", 1), 401)
	policyRequest(t, mux, owner, "POST", accounts, strings.Replace(create, "support", "owner", 1), 400)
	policyRequest(t, mux, owner, "POST", accounts, create, 200)
	token := newAdminSessionFor("clerk")
	policyRequest(t, mux, token, "GET", "/api/admin/inbox", "", 200)
	policyRequest(t, mux, owner, "PATCH", accounts, `{"username":"clerk","role":"analyst","confirmPassword":"fixture-password"}`, 200)
	policyRequest(t, mux, token, "GET", "/api/admin/inbox", "", 404)
	if hasAdminSession(token) {
		t.Fatal("role change retained session")
	}
	token = newAdminSessionFor("clerk")
	response := policyRequest(t, mux, owner, "GET", sessions, "", 200)
	if strings.Contains(response.Body.String(), hashToken(token)) || strings.Contains(response.Body.String(), token) {
		t.Fatal("session secret in response")
	}
	var list struct {
		Sessions []struct {
			Username, ID, Role string
			Current            bool
		}
	}
	if err := json.Unmarshal(response.Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	if len(list.Sessions) != 2 {
		t.Fatal("missing sessions")
	}
	for _, s := range list.Sessions {
		if s.Current {
			if s.Role != "owner" {
				t.Fatal("incorrect current session")
			}
			continue
		}
		if s.Role != "analyst" || s.Username != "clerk" {
			t.Fatal("incorrect role")
		}
		policyRequest(t, mux, owner, "DELETE", sessions, `{"id":"`+s.ID+`","confirmPassword":"fixture-password"}`, 200)
	}
	if hasAdminSession(token) {
		t.Fatal("revocation retained session")
	}
	policyRequest(t, mux, owner, "DELETE", accounts, `{"username":"clerk","confirmPassword":"fixture-password"}`, 200)
	if !usernameAvailable("clerk") {
		t.Fatal("deleted account still exists")
	}
	audit := policyRequest(t, mux, owner, "GET", "/api/admin/audit", "", 200)
	if strings.Contains(audit.Body.String(), "fixture-") || strings.Contains(audit.Body.String(), owner) || strings.Count(audit.Body.String(), `"target":"clerk"`) != 4 {
		t.Fatal("unexpected audit contents")
	}
}
