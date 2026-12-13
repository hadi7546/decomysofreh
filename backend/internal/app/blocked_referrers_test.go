package app

import "testing"

func TestParseBlockedReferrersLegacyAllOn(t *testing.T) {
	entries := parseBlockedReferrers("virasty.com\nsplus.ir\nir.eitaa.messenger\neitaa.com")
	if len(entries) != 4 {
		t.Fatalf("want 4 entries, got %d", len(entries))
	}
	for _, e := range entries {
		if !e.Enabled {
			t.Fatalf("legacy entry %s must stay enabled", e.Host)
		}
	}
}

func TestBlockedReferrerToggleRoundTrip(t *testing.T) {
	entries := parseBlockedReferrers("!virasty.com\nsplus.ir")
	if entries[0].Enabled || !entries[1].Enabled {
		t.Fatalf("toggle parse wrong: %+v", entries)
	}
	if got := serializeBlockedReferrers(entries); got != "!virasty.com\nsplus.ir" {
		t.Fatalf("round trip wrong: %q", got)
	}
}

func TestParseBlockedReferrersDedupes(t *testing.T) {
	entries := parseBlockedReferrers("virasty.com, www.virasty.com\n!virasty.com")
	if len(entries) != 1 || !entries[0].Enabled {
		t.Fatalf("dedupe wrong: %+v", entries)
	}
}
