package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSendMailResend(t *testing.T) {
	var gotAuth string
	var got map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.WriteHeader(200)
		_, _ = w.Write([]byte(`{"id":"test"}`))
	}))
	defer srv.Close()
	old := resendAPIURL
	resendAPIURL = srv.URL
	defer func() { resendAPIURL = old }()
	t.Setenv("WEBLINES_EMAIL_KEY", "")
	t.Setenv("RESEND_API_KEY", "test-key")
	t.Setenv("RESEND_FROM", "")
	t.Setenv("SMTP_HOST", "")

	if !sendMail("tara@example.com", "کد بازیابی سفره‌مو بچین", "hello") {
		t.Fatal("sendMail returned false")
	}
	if gotAuth != "Bearer test-key" {
		t.Fatalf("auth header = %q", gotAuth)
	}
	if got["from"] != "سفره‌مو بچین <support@decomysofreh.ir>" {
		t.Fatalf("from = %v", got["from"])
	}
	if got["subject"] != "کد بازیابی سفره‌مو بچین" || got["text"] != "hello" {
		t.Fatalf("payload = %v", got)
	}
	to, _ := got["to"].([]any)
	if len(to) != 1 || to[0] != "tara@example.com" {
		t.Fatalf("to = %v", got["to"])
	}
}

func TestSendMailResendFailureNoFallback(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(422)
	}))
	defer srv.Close()
	old := resendAPIURL
	resendAPIURL = srv.URL
	defer func() { resendAPIURL = old }()
	t.Setenv("WEBLINES_EMAIL_KEY", "")
	t.Setenv("RESEND_API_KEY", "test-key")
	t.Setenv("SMTP_HOST", "")

	if sendMail("tara@example.com", "s", "b") {
		t.Fatal("sendMail returned true on Resend 422 with no SMTP fallback")
	}
}

func TestSendMailUnconfigured(t *testing.T) {
	t.Setenv("WEBLINES_EMAIL_KEY", "")
	t.Setenv("RESEND_API_KEY", "")
	t.Setenv("SMTP_HOST", "")
	if sendMail("tara@example.com", "s", "b") {
		t.Fatal("sendMail returned true with nothing configured")
	}
}

func TestSendMailWeblinesPrimary(t *testing.T) {
	var gotAuth string
	var got map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.WriteHeader(202)
		_, _ = w.Write([]byte(`{"ok":true,"id":"cm4","status":"sent"}`))
	}))
	defer srv.Close()
	old := weblinesAPIURL
	weblinesAPIURL = srv.URL
	defer func() { weblinesAPIURL = old }()
	t.Setenv("WEBLINES_EMAIL_KEY", "wl_test")
	t.Setenv("WEBLINES_FROM", "")
	// Resend also configured: Weblines must win.
	t.Setenv("RESEND_API_KEY", "test-key")
	t.Setenv("SMTP_HOST", "")

	if !sendMail("tara@example.com", "کد بازیابی سفره‌مو بچین", "hello") {
		t.Fatal("sendMail returned false")
	}
	if gotAuth != "Bearer wl_test" {
		t.Fatalf("auth header = %q", gotAuth)
	}
	if got["from"] != "support@decomysofreh.ir" || got["fromName"] != "سفره‌مو بچین" {
		t.Fatalf("from = %v / %v", got["from"], got["fromName"])
	}
	if got["to"] != "tara@example.com" || got["subject"] != "کد بازیابی سفره‌مو بچین" || got["text"] != "hello" {
		t.Fatalf("payload = %v", got)
	}
}

func TestSendMailWeblinesFailureFallsBackToResend(t *testing.T) {
	wl := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(429)
		_, _ = w.Write([]byte(`{"ok":false,"error":{"code":"quota_exceeded","message":"x"}}`))
	}))
	defer wl.Close()
	oldWL := weblinesAPIURL
	weblinesAPIURL = wl.URL
	defer func() { weblinesAPIURL = oldWL }()

	resendHit := false
	rs := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		resendHit = true
		w.WriteHeader(200)
	}))
	defer rs.Close()
	oldRS := resendAPIURL
	resendAPIURL = rs.URL
	defer func() { resendAPIURL = oldRS }()

	t.Setenv("WEBLINES_EMAIL_KEY", "wl_test")
	t.Setenv("RESEND_API_KEY", "test-key")
	t.Setenv("SMTP_HOST", "")

	if !sendMail("tara@example.com", "s", "b") {
		t.Fatal("sendMail returned false despite Resend fallback")
	}
	if !resendHit {
		t.Fatal("Resend fallback was not called")
	}
}
