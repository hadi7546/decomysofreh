package app

// S3 read-mirror + write-through (src/lib/s3.ts parity, PARITY-SPEC §2/§8).
//
// Reads of sofreh photos, attached files and sealed voice notes can come
// from the S3 bucket instead of local disk. Letter attachments are also
// uploaded to S3 at write time (putS3Object); everything else keeps the
// original design: writes stay on local disk and an external mirror cron
// copies them to S3. S3 is read first and local disk is the fallback when
// S3 fails or has not mirrored the file yet. Disabled unless S3_ENDPOINT
// (http/https), S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY are all set, in
// which case reads and writes behave exactly as local-disk-only.
//
// The endpoint is path-style (ENDPOINT/<bucket>/<prefix>/<key…>), each
// segment URI-encoded; no bucket-existence check is made. S3_REGION is
// only used for SigV4 signing. Credentials never appear in a log line.

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	s3ObjectTimeout = 5 * time.Second
	// An attachment PUT can carry a 10MB letter file, so it needs far
	// more than the 5s read budget.
	s3PutTimeout = 60 * time.Second
	// Listing feeds admin stats from a background refresh, never from
	// the request path, so it can afford to be slow: Parspack takes
	// roughly 8ms per object, so a 1000-object page needs ~8s. The old
	// 2.5s cap timed out on every page and the stats silently fell
	// back to the local disk scan.
	s3ListTimeout  = 30 * time.Second
	s3ListMaxPages = 20
)

// init wires the hooks declared in db.go (storage stats) and
// handlers_public.go (object reads). Both hooks stay safe when S3 is
// disabled: they simply report failure and callers fall back to local
// disk / a local directory scan.
func init() {
	s3ListPrefix = listS3Prefix
	s3GetObject = getS3Object
}

// s3Enabled mirrors s3.ts: all four env vars plus an http(s) endpoint.
func s3Enabled() bool {
	return (strings.HasPrefix(s3Endpoint, "http://") ||
		strings.HasPrefix(s3Endpoint, "https://")) &&
		s3Bucket != "" && s3AccessKey != "" && s3SecretKey != ""
}

// s3URIEncode is SigV4 URI encoding: encodeURIComponent leaves !'()*
// unescaped, SigV4 wants them escaped too. Slashes in query values are
// encoded (encodeURIComponent already does that); path segments are
// encoded separately by the caller so their slashes survive.
func s3URIEncode(s string) string {
	return strings.NewReplacer(
		"!", "%21", "'", "%27", "*", "%2A", "(", "%28", ")", "%29",
	).Replace(encodeURIComponent(s))
}

func s3HMAC(key []byte, data string) []byte {
	m := hmac.New(sha256.New, key)
	m.Write([]byte(data))
	return m.Sum(nil)
}

// s3Outcome distinguishes the three ways a signed GET can end, because
// the callers treat them differently: an HTTP error status (a 404
// S3-miss is a normal "not mirrored yet") is silent, while a network
// failure/timeout logs the fallback warning for object reads.
type s3Outcome int

const (
	s3OK s3Outcome = iota
	s3HTTPError
	s3NetworkError // also: disabled, unparsable endpoint, body read error
	s3RateLimited  // 429 or 5xx from the provider: worth a backed-off retry
)

// s3SignedGet performs one SigV4-signed GET.
func s3SignedGet(path string, query [][2]string, timeout time.Duration) ([]byte, s3Outcome) {
	return s3SignedRequest("GET", path, query, timeout)
}

// s3SignedRequest performs one SigV4-signed request with an empty body.
func s3SignedRequest(method, path string, query [][2]string, timeout time.Duration) ([]byte, s3Outcome) {
	return s3SignedRequestBody(method, path, query, nil, "", timeout)
}

// s3SignedRequestBody performs one SigV4-signed request, optionally with a
// body (PUT). path is already URI-encoded; query pairs are encoded and
// sorted here, and the exact same string goes on the wire. Signed headers
// are host;x-amz-content-sha256;x-amz-date, where x-amz-content-sha256 is
// the SHA-256 of body (the empty-payload hash when body is nil). Never
// returns an error; failures come back as an outcome.
func s3SignedRequestBody(method, path string, query [][2]string, body []byte, contentType string, timeout time.Duration) ([]byte, s3Outcome) {
	if !s3Enabled() {
		return nil, s3NetworkError
	}
	endpoint, err := url.Parse(s3Endpoint)
	if err != nil || endpoint.Host == "" || endpoint.User != nil {
		return nil, s3NetworkError
	}
	// Canonical host, like Node's new URL(ENDPOINT).host: lowercased
	// hostname, default port stripped, non-default port kept.
	host := strings.ToLower(endpoint.Hostname())
	if strings.Contains(host, ":") { // IPv6 literal
		host = "[" + host + "]"
	}
	if port := endpoint.Port(); port != "" &&
		!(endpoint.Scheme == "https" && port == "443") &&
		!(endpoint.Scheme == "http" && port == "80") {
		host += ":" + port
	}

	encoded := make([][2]string, len(query))
	for i, kv := range query {
		encoded[i] = [2]string{s3URIEncode(kv[0]), s3URIEncode(kv[1])}
	}
	sort.SliceStable(encoded, func(i, j int) bool { return encoded[i][0] < encoded[j][0] })
	parts := make([]string, len(encoded))
	for i, kv := range encoded {
		parts[i] = kv[0] + "=" + kv[1]
	}
	canonicalQuery := strings.Join(parts, "&")

	amzDate := time.Now().UTC().Format("20060102T150405Z")
	dateStamp := amzDate[:8]
	payloadSum := sha256.Sum256(body)
	payloadHash := hex.EncodeToString(payloadSum[:])
	scope := dateStamp + "/" + s3Region + "/s3/aws4_request"
	signedHeaders := "host;x-amz-content-sha256;x-amz-date"
	canonicalRequest := strings.Join([]string{
		method, path, canonicalQuery,
		"host:" + host,
		"x-amz-content-sha256:" + payloadHash,
		"x-amz-date:" + amzDate,
		"", signedHeaders, payloadHash,
	}, "\n")
	canonicalHash := sha256.Sum256([]byte(canonicalRequest))
	stringToSign := strings.Join([]string{
		"AWS4-HMAC-SHA256", amzDate, scope,
		hex.EncodeToString(canonicalHash[:]),
	}, "\n")
	kDate := s3HMAC([]byte("AWS4"+s3SecretKey), dateStamp)
	kRegion := s3HMAC(kDate, s3Region)
	kService := s3HMAC(kRegion, "s3")
	kSigning := s3HMAC(kService, "aws4_request")
	signature := hex.EncodeToString(s3HMAC(kSigning, stringToSign))

	// Wire URL is ENDPOINT + path exactly like s3.ts (so an endpoint
	// with a path prefix keeps Node's behavior: the prefix is on the
	// wire but not in the signed canonical path).
	wireURL := s3Endpoint + path
	if canonicalQuery != "" {
		wireURL += "?" + canonicalQuery
	}
	var reqBody io.Reader
	if body != nil {
		reqBody = bytes.NewReader(body)
	}
	req, err := http.NewRequest(method, wireURL, reqBody)
	if err != nil {
		return nil, s3NetworkError
	}
	// Keep the encoded path byte-for-byte on the wire (Go would
	// otherwise re-escape characters encodeURIComponent leaves alone,
	// e.g. !'()*, breaking the signature). EscapedPath validates
	// RawPath against Path and falls back if it does not match.
	req.URL.RawPath = endpoint.EscapedPath() + path
	req.Host = host
	req.Header.Set("Authorization", "AWS4-HMAC-SHA256 Credential="+
		s3AccessKey+"/"+scope+", SignedHeaders="+signedHeaders+
		", Signature="+signature)
	req.Header.Set("X-Amz-Content-Sha256", payloadHash)
	req.Header.Set("X-Amz-Date", amzDate)
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}

	// Client.Timeout covers the whole exchange including the body
	// read, like AbortSignal.timeout in Node. A fresh Client with a
	// nil Transport still shares http.DefaultTransport's pool.
	client := &http.Client{Timeout: timeout}
	res, err := client.Do(req)
	if err != nil {
		return nil, s3NetworkError
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusTooManyRequests || res.StatusCode >= 500 {
		return nil, s3RateLimited
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, s3HTTPError
	}
	respBody, err := io.ReadAll(res.Body)
	if err != nil {
		return nil, s3NetworkError
	}
	if respBody == nil {
		respBody = []byte{}
	}
	return respBody, s3OK
}

// getS3Object is the SigV4-signed GET for one object key (e.g.
// "uploads/<32hex>.webp"). ok=false on any failure/disabled so the
// caller falls back to local disk; a network failure (but not an HTTP
// error status, and not the disabled case) logs the fallback warning,
// exactly like s3.ts.
// Parspack answers 429 when the unlock wave fires parallel GETs, and
// every 429 used to surface as a 404 voice/file for the owner. A single
// read succeeds even mid-wave, so the provider limit is about rate and
// concurrency, not a dead quota: keep only a few reads in flight, pace
// request starts, coalesce duplicate reads of the same object, and
// retry gently instead of amplifying the wave fourfold. Callers cache
// a successful read on local disk (storedBytes), so each object needs
// the provider at most once.
var s3ReadSem = make(chan struct{}, 6)

const (
	s3ReadStartInterval = 150 * time.Millisecond
	s3ReadQueueWait     = 30 * time.Second
)

var (
	s3PaceMu    sync.Mutex
	s3NextStart time.Time
)

func paceS3Read() {
	s3PaceMu.Lock()
	now := time.Now()
	start := s3NextStart
	if start.Before(now) {
		start = now
	}
	s3NextStart = start.Add(s3ReadStartInterval)
	s3PaceMu.Unlock()
	if wait := time.Until(start); wait > 0 {
		time.Sleep(wait)
	}
}

type s3ReadCall struct {
	done chan struct{}
	body []byte
	ok   bool
}

var (
	s3InflightMu sync.Mutex
	s3Inflight   = map[string]*s3ReadCall{}
)

func getS3Object(key string) ([]byte, bool) {
	s3InflightMu.Lock()
	if call, flying := s3Inflight[key]; flying {
		s3InflightMu.Unlock()
		<-call.done
		return call.body, call.ok
	}
	call := &s3ReadCall{done: make(chan struct{})}
	s3Inflight[key] = call
	s3InflightMu.Unlock()
	call.body, call.ok = fetchS3Object(key)
	s3InflightMu.Lock()
	delete(s3Inflight, key)
	s3InflightMu.Unlock()
	close(call.done)
	return call.body, call.ok
}

func fetchS3Object(key string) ([]byte, bool) {
	segments := append([]string{s3Bucket, s3Prefix}, strings.Split(key, "/")...)
	for i, s := range segments {
		segments[i] = encodeURIComponent(s)
	}
	path := "/" + strings.Join(segments, "/")
	select {
	case s3ReadSem <- struct{}{}:
	case <-time.After(s3ReadQueueWait):
		log.Printf("[s3] read queue wait exceeded")
		return nil, false
	}
	defer func() { <-s3ReadSem }()
	backoff := []time.Duration{0, 1200 * time.Millisecond, 3500 * time.Millisecond}
	for attempt, wait := range backoff {
		if wait > 0 {
			// Small jitter so queued readers do not retry in lockstep.
			time.Sleep(wait + time.Duration(time.Now().UnixNano()%400)*time.Millisecond)
		}
		paceS3Read()
		body, outcome := s3SignedGet(path, nil, s3ObjectTimeout)
		if outcome == s3OK {
			return body, true
		}
		if outcome != s3RateLimited || attempt == len(backoff)-1 {
			if outcome == s3NetworkError && s3Enabled() {
				log.Printf("[s3] read failed, falling back to local disk")
			}
			if outcome == s3RateLimited {
				log.Printf("[s3] read still rate limited after %d attempts", attempt+1)
			}
			return nil, false
		}
	}
	return nil, false
}

// putS3Object uploads one object (e.g. "files/<32hex>") to the bucket with
// a SigV4-signed PUT. Used for letter attachments so a picture lands in S3
// at write time; the local copy stays as the fallback. ok=false on any
// failure/disabled, and the caller keeps serving from local disk.
func putS3Object(key string, data []byte, contentType string) bool {
	if !s3Enabled() {
		return false
	}
	segments := append([]string{s3Bucket, s3Prefix}, strings.Split(key, "/")...)
	for i, s := range segments {
		segments[i] = encodeURIComponent(s)
	}
	_, outcome := s3SignedRequestBody("PUT", "/"+strings.Join(segments, "/"), nil, data, contentType, s3PutTimeout)
	return outcome == s3OK
}

func s3XMLUnescape(s string) string {
	s = strings.ReplaceAll(s, "&lt;", "<")
	s = strings.ReplaceAll(s, "&gt;", ">")
	s = strings.ReplaceAll(s, "&quot;", `"`)
	s = strings.ReplaceAll(s, "&apos;", "'")
	s = strings.ReplaceAll(s, "&amp;", "&")
	return s
}

var (
	s3ContentsRe  = regexp.MustCompile(`(?s)<Contents>(.*?)</Contents>`)
	s3KeyRe       = regexp.MustCompile(`(?s)<Key>(.*?)</Key>`)
	s3SizeRe      = regexp.MustCompile(`<Size>(\d+)</Size>`)
	s3TruncatedRe = regexp.MustCompile(`<IsTruncated>true</IsTruncated>`)
	s3TokenRe     = regexp.MustCompile(`(?s)<NextContinuationToken>(.*?)</NextContinuationToken>`)
)

// listS3Prefix counts objects and total size under one prefix (e.g.
// "uploads/") via ListObjectsV2, following continuation tokens for at
// most 20 pages. Folder-marker keys (trailing slash) are not counted.
// ok=false on any failure/disabled/invalid XML/over-page-cap so the
// caller falls back to a local directory scan rather than reporting a
// partial sum.
func listS3Prefix(prefix string) (DirStats, bool) {
	var stats DirStats
	if !s3Enabled() {
		return stats, false
	}
	fullPrefix := s3Prefix + "/" + strings.TrimLeft(prefix, "/")
	token := ""
	for page := 0; page < s3ListMaxPages; page++ {
		query := [][2]string{
			{"list-type", "2"},
			{"max-keys", "1000"},
			{"prefix", fullPrefix},
		}
		if token != "" {
			query = append(query, [2]string{"continuation-token", token})
		}
		body, outcome := s3SignedGet("/"+encodeURIComponent(s3Bucket), query, s3ListTimeout)
		if outcome != s3OK {
			log.Printf("[s3] list %s page %d failed, keeping previous storage stats", prefix, page)
			return DirStats{}, false
		}
		xml := string(body)
		if !strings.Contains(xml, "<ListBucketResult") {
			return DirStats{}, false
		}
		for _, m := range s3ContentsRe.FindAllStringSubmatch(xml, -1) {
			keyMatch := s3KeyRe.FindStringSubmatch(m[1])
			sizeMatch := s3SizeRe.FindStringSubmatch(m[1])
			if keyMatch == nil || sizeMatch == nil {
				continue
			}
			key := keyMatch[1]
			size, err := strconv.ParseInt(sizeMatch[1], 10, 64)
			if key == "" || strings.HasSuffix(key, "/") || err != nil {
				continue
			}
			stats.Count++
			stats.Bytes += size
		}
		if !s3TruncatedRe.MatchString(xml) {
			return stats, true
		}
		tokenMatch := s3TokenRe.FindStringSubmatch(xml)
		if tokenMatch == nil {
			return DirStats{}, false
		}
		token = s3XMLUnescape(tokenMatch[1])
		if token == "" {
			return DirStats{}, false
		}
	}
	// More pages than the cap: failure rather than a partial sum.
	return DirStats{}, false
}

// deleteS3Object erases one mirrored object (owner deleted their
// sofreh). S3 DELETE is idempotent, so a missing object still counts
// as success. Disabled S3 reports false; the caller only calls this
// when s3Enabled.
func deleteS3Object(key string) bool {
	segments := append([]string{s3Bucket, s3Prefix}, strings.Split(key, "/")...)
	for i, seg := range segments {
		segments[i] = encodeURIComponent(seg)
	}
	_, outcome := s3SignedRequest("DELETE", "/"+strings.Join(segments, "/"), nil, s3ObjectTimeout)
	return outcome == s3OK
}
