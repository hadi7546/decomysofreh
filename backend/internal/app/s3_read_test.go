package app

import (
	"os"
	"path/filepath"
	"testing"
)

// A mirrored-only object fetched from S3 is cached on local disk, so
// the next read never touches the provider again.
func TestStoredBytesCachesS3ReadLocally(t *testing.T) {
	oldHook := s3GetObject
	defer func() { s3GetObject = oldHook }()
	calls := 0
	s3GetObject = func(key string) ([]byte, bool) {
		calls++
		if key != "audio/abc" {
			t.Fatalf("key = %q", key)
		}
		return []byte("sealed-voice"), true
	}
	local := filepath.Join(t.TempDir(), "audio", "abc")
	body, ok := storedBytes("audio/abc", local)
	if !ok || string(body) != "sealed-voice" {
		t.Fatalf("first read = %q, %v", body, ok)
	}
	if cached, err := os.ReadFile(local); err != nil || string(cached) != "sealed-voice" {
		t.Fatalf("cache file = %q, %v", cached, err)
	}
	body, ok = storedBytes("audio/abc", local)
	if !ok || string(body) != "sealed-voice" {
		t.Fatalf("second read = %q, %v", body, ok)
	}
	if calls != 1 {
		t.Fatalf("s3 calls = %d, want 1", calls)
	}
}
