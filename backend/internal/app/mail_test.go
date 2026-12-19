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
	t.Setenv("RESEND_API_KEY", "test-key")
	t.Setenv("SMTP_HOST", "")

	if sendMail("tara@example.com", "s", "b") {
		t.Fatal("sendMail returned true on Resend 422 with no SMTP fallback")
	}
}

func TestSendMailUnconfigured(t *testing.T) {
	t.Setenv("RESEND_API_KEY", "")
	t.Setenv("SMTP_HOST", "")
	if sendMail("tara@example.com", "s", "b") {
		t.Fatal("sendMail returned true with nothing configured")
	}
}
