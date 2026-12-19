package app

// Transactional mail, configured only by environment. Primary path is
// the Weblines transactional email API over HTTPS
// (WEBLINES_EMAIL_KEY, optional WEBLINES_FROM, default
// support@decomysofreh.ir). If Weblines is unset or fails, the Resend
// REST API is the fallback (RESEND_API_KEY, optional RESEND_FROM,
// default support@decomysofreh.ir): the production server cannot open
// outbound SMTP ports, but 443 works. Plain SMTP stays as a last
// fallback when configured: SMTP_HOST, SMTP_PORT (default 587),
// SMTP_USER, SMTP_PASS, SMTP_FROM (default SMTP_USER), SMTP_TLS
// (starttls default, tls, or none for a local catcher). With nothing
// configured, sendMail reports false and the UI tells the owner the
// code was not emailed instead of pretending.

import (
	"bytes"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/smtp"
	"os"
	"strings"
	"time"
)

func smtpConfigured() bool { return os.Getenv("SMTP_HOST") != "" }

// API URLs are vars so tests can point them at a local server.
var weblinesAPIURL = "https://console.weblines.ir/api/v1/email"
var resendAPIURL = "https://api.resend.com/emails"

func sendMail(to, subject, body string) bool {
	if key := os.Getenv("WEBLINES_EMAIL_KEY"); key != "" {
		if sendMailWeblines(key, to, subject, body) {
			return true
		}
		// Fall through to Resend if that is configured too.
	}
	if key := os.Getenv("RESEND_API_KEY"); key != "" {
		if sendMailResend(key, to, subject, body) {
			return true
		}
		// Fall through to SMTP if that is configured too.
	}
	return sendMailSMTP(to, subject, body)
}

func sendMailWeblines(key, to, subject, body string) bool {
	from := os.Getenv("WEBLINES_FROM")
	if from == "" {
		from = "support@decomysofreh.ir"
	}
	payload, err := json.Marshal(map[string]any{
		"from":     from,
		"fromName": "سفره‌مو بچین",
		"to":       to,
		"subject":  subject,
		"text":     body,
	})
	if err != nil {
		return false
	}
	req, err := http.NewRequest(http.MethodPost, weblinesAPIURL, bytes.NewReader(payload))
	if err != nil {
		return false
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")
	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	// Weblines answers 202 on success; errors carry ok:false.
	return resp.StatusCode >= 200 && resp.StatusCode < 300
}

func sendMailResend(key, to, subject, body string) bool {
	from := os.Getenv("RESEND_FROM")
	if from == "" {
		from = "support@decomysofreh.ir"
	}
	payload, err := json.Marshal(map[string]any{
		"from":    "سفره‌مو بچین <" + from + ">",
		"to":      []string{to},
		"subject": subject,
		"text":    body,
	})
	if err != nil {
		return false
	}
	req, err := http.NewRequest(http.MethodPost, resendAPIURL, bytes.NewReader(payload))
	if err != nil {
		return false
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")
	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	return resp.StatusCode >= 200 && resp.StatusCode < 300
}

func sendMailSMTP(to, subject, body string) bool {
	host := os.Getenv("SMTP_HOST")
	if host == "" {
		return false
	}
	port := os.Getenv("SMTP_PORT")
	if port == "" {
		port = "587"
	}
	from := os.Getenv("SMTP_FROM")
	if from == "" {
		from = os.Getenv("SMTP_USER")
	}
	if from == "" {
		from = "no-reply@decomysofreh.ir"
	}
	msg := "From: =?UTF-8?B?" + base64.StdEncoding.EncodeToString([]byte("سفره‌مو بچین")) + "?= <" + from + ">\r\n" +
		"To: <" + to + ">\r\n" +
		"Subject: =?UTF-8?B?" + base64.StdEncoding.EncodeToString([]byte(subject)) + "?=\r\n" +
		"MIME-Version: 1.0\r\n" +
		"Content-Type: text/plain; charset=UTF-8\r\n" +
		"Content-Transfer-Encoding: base64\r\n\r\n" +
		base64.StdEncoding.EncodeToString([]byte(strings.ReplaceAll(body, "\n", "\r\n"))) + "\r\n"

	addr := net.JoinHostPort(host, port)
	dialer := &net.Dialer{Timeout: 10 * time.Second}
	var conn net.Conn
	var err error
	mode := os.Getenv("SMTP_TLS")
	if mode == "tls" {
		conn, err = tls.DialWithDialer(dialer, "tcp", addr, &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12})
	} else {
		conn, err = dialer.Dial("tcp", addr)
	}
	if err != nil {
		return false
	}
	_ = conn.SetDeadline(time.Now().Add(20 * time.Second))
	c, err := smtp.NewClient(conn, host)
	if err != nil {
		return false
	}
	defer c.Close()
	if mode != "tls" && mode != "none" {
		if ok, _ := c.Extension("STARTTLS"); ok {
			if err := c.StartTLS(&tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}); err != nil {
				return false
			}
		}
	}
	if user := os.Getenv("SMTP_USER"); user != "" {
		if err := c.Auth(smtp.PlainAuth("", user, os.Getenv("SMTP_PASS"), host)); err != nil {
			return false
		}
	}
	if err := c.Mail(from); err != nil {
		return false
	}
	if err := c.Rcpt(to); err != nil {
		return false
	}
	wc, err := c.Data()
	if err != nil {
		return false
	}
	if _, err := fmt.Fprint(wc, msg); err != nil {
		return false
	}
	if err := wc.Close(); err != nil {
		return false
	}
	return c.Quit() == nil
}
