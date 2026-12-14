package app

import "testing"

func TestTokenBucketSeedAndRefill(t *testing.T) {
	var b tokenBucket
	now := int64(1_800_000_000_000)
	// Restart seeding: 250 created in the last hour against a quota of
	// 300 leaves 50 tokens, not a fresh 300.
	b.ensureLocked(300, now, 250)
	if b.tokens != 50 {
		t.Fatalf("seeded tokens = %v, want 50", b.tokens)
	}
	// Over-quota last hour seeds empty; next token after 12s at 300/h.
	b2 := tokenBucket{}
	b2.ensureLocked(300, now, 900)
	if b2.tokens != 0 {
		t.Fatalf("over-quota seed = %v, want 0", b2.tokens)
	}
	if got := b2.retryAtLocked(now) - now; got != 12_000 {
		t.Fatalf("retry wait = %dms, want 12000", got)
	}
	// Idle accumulation caps at twice the quota.
	b.ensureLocked(300, now+10*3_600_000, 0)
	if b.tokens != 600 {
		t.Fatalf("accumulated tokens = %v, want capped 600", b.tokens)
	}
	// Quota change reseeds from the DB count.
	b.ensureLocked(100, now, 30)
	if b.tokens != 70 {
		t.Fatalf("reseeded tokens = %v, want 70", b.tokens)
	}
}
