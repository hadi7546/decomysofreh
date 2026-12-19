package app

// Transactional mail over plain SMTP, configured only by environment:
// SMTP_HOST, SMTP_PORT (default 587), SMTP_USER, SMTP_PASS, SMTP_FROM
// (default SMTP_USER), SMTP_TLS (starttls default, tls, or none for a
// local catcher). With no SMTP_HOST, sendMail reports false and the UI
// tells the owner the code was not emailed instead of pretending.

import (
	"crypto/tls"
	"encoding/base64"
	"fmt"
	"net"
	"net/smtp"
	"os"
	"strings"
	"time"
)

func smtpConfigured() bool { return os.Getenv("SMTP_HOST") != "" }

func sendMail(to, subject, body string) bool {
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
