package app

import "testing"

func TestNormalizeUsername(t *testing.T) {
	if u, ok := normalizeUsername(" @Tara_2026 "); !ok || u != "tara_2026" {
		t.Fatalf("got %q %v", u, ok)
	}
	for _, bad := range []string{"ab", "admin", "تارا", "a b", "-abc"} {
		if _, ok := normalizeUsername(bad); ok {
			t.Fatalf("accepted %q", bad)
		}
	}
}
