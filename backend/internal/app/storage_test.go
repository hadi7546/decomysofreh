package app

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// resetStorageCache clears the storage cache globals between tests.
func resetStorageCache() {
	storageMu.Lock()
	storageCache = nil
	storageCacheAt = 0
	storageRetryAt = 0
	storageInflight = false
	storageMu.Unlock()
}

func waitForStorage(t *testing.T, want int64) StorageStats {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if st := storageStats(); st.Audio.Count == want && st.Source == "s3" {
			return st
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("storage stats never reached audio count %d", want)
	return StorageStats{}
}

// A slow S3 listing must not block the caller, and once it lands the
// S3 totals replace the local placeholder.
func TestStorageStatsS3Totals(t *testing.T) {
	previous := dataDir
	dataDir = t.TempDir()
	defer func() { dataDir = previous }()
	if err := os.MkdirAll(videoDir(), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(videoDir(), "test"), []byte("video"), 0600); err != nil {
		t.Fatal(err)
	}
	if st := localStorageStats(); st.Video != (DirStats{1, 5}) {
		t.Fatal(st)
	}

	oldHook := s3ListPrefix
	oldEndpoint, oldBucket, oldAccess, oldSecret := s3Endpoint, s3Bucket, s3AccessKey, s3SecretKey
	defer func() {
		s3ListPrefix = oldHook
		s3Endpoint, s3Bucket, s3AccessKey, s3SecretKey = oldEndpoint, oldBucket, oldAccess, oldSecret
		resetStorageCache()
	}()
	s3Endpoint, s3Bucket, s3AccessKey, s3SecretKey = "https://example.invalid", "bucket", "ak", "sk"
	s3ListPrefix = func(prefix string) (DirStats, bool) {
		time.Sleep(50 * time.Millisecond)
		switch prefix {
		case "uploads/":
			return DirStats{Count: 314, Bytes: 171_000_000}, true
		case "audio/":
			return DirStats{Count: 2316, Bytes: 125_000_000}, true
		default:
			return DirStats{}, true
		}
	}
	resetStorageCache()
	start := time.Now()
	st := storageStats()
	if elapsed := time.Since(start); elapsed > 40*time.Millisecond {
		t.Fatalf("storageStats blocked for %v on a slow listing", elapsed)
	}
	if st.Source != "local" {
		t.Fatalf("first call should serve the local placeholder, got %q", st.Source)
	}
	st = waitForStorage(t, 2316)
	if st.Video != (DirStats{1, 5}) {
		t.Fatal("S3 totals omitted local video", st)
	}
	if st.Photos.Count != 314 {
		t.Fatalf("photos count = %d, want 314", st.Photos.Count)
	}
}

// A failed refresh keeps the previous S3 numbers instead of falling
// back to the small local subset.
func TestStorageStatsKeepsS3OnFailure(t *testing.T) {
	oldHook := s3ListPrefix
	oldEndpoint, oldBucket, oldAccess, oldSecret := s3Endpoint, s3Bucket, s3AccessKey, s3SecretKey
	defer func() {
		s3ListPrefix = oldHook
		s3Endpoint, s3Bucket, s3AccessKey, s3SecretKey = oldEndpoint, oldBucket, oldAccess, oldSecret
		resetStorageCache()
	}()
	s3Endpoint, s3Bucket, s3AccessKey, s3SecretKey = "https://example.invalid", "bucket", "ak", "sk"
	s3ListPrefix = func(prefix string) (DirStats, bool) {
		return DirStats{Count: 100, Bytes: 1000}, true
	}
	resetStorageCache()
	waitForStorage(t, 100)

	// Expire the cache and make every listing fail.
	s3ListPrefix = func(prefix string) (DirStats, bool) { return DirStats{}, false }
	storageMu.Lock()
	storageCacheAt = 0
	storageMu.Unlock()
	st := storageStats()
	if st.Source != "s3" || st.Audio.Count != 100 {
		t.Fatalf("stale S3 numbers should be served, got %+v", st)
	}
	time.Sleep(50 * time.Millisecond)
	st = storageStats()
	if st.Source != "s3" || st.Audio.Count != 100 {
		t.Fatalf("failed refresh replaced S3 numbers: %+v", st)
	}
}

// listS3Prefix follows continuation tokens past the 1000-key page.
func TestListS3PrefixPagination(t *testing.T) {
	oldEndpoint, oldBucket, oldAccess, oldSecret := s3Endpoint, s3Bucket, s3AccessKey, s3SecretKey
	defer func() {
		s3Endpoint, s3Bucket, s3AccessKey, s3SecretKey = oldEndpoint, oldBucket, oldAccess, oldSecret
	}()
	page := func(start, n int, truncated bool) string {
		s := "<ListBucketResult>"
		for i := start; i < start+n; i++ {
			s += "<Contents><Key>yalda-uploads/audio/x</Key><Size>10</Size></Contents>"
		}
		if truncated {
			s += "<IsTruncated>true</IsTruncated><NextContinuationToken>tok2</NextContinuationToken>"
		}
		return s + "</ListBucketResult>"
	}
	srv := newTestServer(t, func(token string) string {
		if token == "" {
			return page(0, 1000, true)
		}
		return page(1000, 500, false)
	})
	s3Endpoint, s3Bucket, s3AccessKey, s3SecretKey = srv, "bucket", "ak", "sk"
	st, ok := listS3Prefix("audio/")
	if !ok || st.Count != 1500 || st.Bytes != 15000 {
		t.Fatalf("listS3Prefix = %+v ok=%v, want 1500 objects / 15000 bytes", st, ok)
	}
}

func newTestServer(t *testing.T, body func(token string) string) string {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/xml")
		_, _ = w.Write([]byte(body(r.URL.Query().Get("continuation-token"))))
	}))
	t.Cleanup(srv.Close)
	return srv.URL
}

// putS3Object signs and sends a PUT carrying the object bytes.
func TestPutS3Object(t *testing.T) {
	oldEndpoint, oldBucket, oldAccess, oldSecret, oldPrefix := s3Endpoint, s3Bucket, s3AccessKey, s3SecretKey, s3Prefix
	defer func() {
		s3Endpoint, s3Bucket, s3AccessKey, s3SecretKey, s3Prefix = oldEndpoint, oldBucket, oldAccess, oldSecret, oldPrefix
	}()
	var gotMethod, gotPath, gotBody, gotType, gotAuth, gotPayloadHash string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		gotMethod, gotPath, gotBody = r.Method, r.URL.Path, string(b)
		gotType, gotAuth = r.Header.Get("Content-Type"), r.Header.Get("Authorization")
		gotPayloadHash = r.Header.Get("X-Amz-Content-Sha256")
		w.WriteHeader(200)
	}))
	defer srv.Close()
	s3Endpoint, s3Bucket, s3AccessKey, s3SecretKey, s3Prefix = srv.URL, "bucket", "ak", "sk", "yalda-uploads"

	if !putS3Object("files/abc123", []byte("hello"), "image/png") {
		t.Fatal("putS3Object failed")
	}
	if gotMethod != "PUT" || gotPath != "/bucket/yalda-uploads/files/abc123" {
		t.Fatalf("request = %s %s, want PUT /bucket/yalda-uploads/files/abc123", gotMethod, gotPath)
	}
	if gotBody != "hello" || gotType != "image/png" {
		t.Fatalf("body/type = %q/%q, want hello/image/png", gotBody, gotType)
	}
	wantHash := sha256.Sum256([]byte("hello"))
	if gotPayloadHash != hex.EncodeToString(wantHash[:]) {
		t.Fatalf("payload hash = %q, want the SHA-256 of the body", gotPayloadHash)
	}
	if !strings.HasPrefix(gotAuth, "AWS4-HMAC-SHA256 Credential=ak/") {
		t.Fatalf("authorization = %q, want a SigV4 header for ak", gotAuth)
	}
}
