package app

// S3 read-mirror (src/lib/s3.ts parity, PARITY-SPEC §2/§8).
//
// Reads of sofreh photos, attached files and sealed voice notes can come
// from the S3 bucket instead of local disk. Writes always stay on local
// disk; an external mirror cron copies them to S3. S3 is read first and
// local disk is the fallback when S3 fails or has not mirrored the file
// yet. Disabled unless S3_ENDPOINT (http/https), S3_BUCKET,
// S3_ACCESS_KEY and S3_SECRET_KEY are all set, in which case reads behave
// exactly as local-disk-only.
//
// The endpoint is path-style (ENDPOINT/<bucket>/<prefix>/<key…>), each
// segment URI-encoded; no bucket-existence check is made. S3_REGION is
// only used for SigV4 signing. Credentials never appear in a log line.

import (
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
	"time"
)

const (
	s3ObjectTimeout = 5 * time.Second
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
)

// s3SignedGet performs one SigV4-signed GET.
func s3SignedGet(path string, query [][2]string, timeout time.Duration) ([]byte, s3Outcome) {
	return s3SignedRequest("GET", path, query, timeout)
}

// s3SignedRequest performs one SigV4-signed request. path is already
// URI-encoded; query pairs are encoded and sorted here, and the exact
// same string goes on the wire. Signed headers are
// host;x-amz-content-sha256;x-amz-date with the empty-payload hash.
// Never returns an error; failures come back as an outcome.
func s3SignedRequest(method, path string, query [][2]string, timeout time.Duration) ([]byte, s3Outcome) {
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
	emptyHash := sha256.Sum256(nil)
	payloadHash := hex.EncodeToString(emptyHash[:])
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
	req, err := http.NewRequest(method, wireURL, nil)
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

	// Client.Timeout covers the whole exchange including the body
	// read, like AbortSignal.timeout in Node. A fresh Client with a
	// nil Transport still shares http.DefaultTransport's pool.
	client := &http.Client{Timeout: timeout}
	res, err := client.Do(req)
	if err != nil {
		return nil, s3NetworkError
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, s3HTTPError
	}
	body, err := io.ReadAll(res.Body)
	if err != nil {
		return nil, s3NetworkError
	}
	if body == nil {
		body = []byte{}
	}
	return body, s3OK
}

// getS3Object is the SigV4-signed GET for one object key (e.g.
// "uploads/<32hex>.webp"). ok=false on any failure/disabled so the
// caller falls back to local disk; a network failure (but not an HTTP
// error status, and not the disabled case) logs the fallback warning,
// exactly like s3.ts.
func getS3Object(key string) ([]byte, bool) {
	segments := append([]string{s3Bucket, s3Prefix}, strings.Split(key, "/")...)
	for i, s := range segments {
		segments[i] = encodeURIComponent(s)
	}
	body, outcome := s3SignedGet("/"+strings.Join(segments, "/"), nil, s3ObjectTimeout)
	if outcome != s3OK {
		if outcome == s3NetworkError && s3Enabled() {
			log.Printf("[s3] read failed, falling back to local disk")
		}
		return nil, false
	}
	return body, true
}

// s3XMLUnescape mirrors the replacement chain in s3.ts (&amp; last).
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
