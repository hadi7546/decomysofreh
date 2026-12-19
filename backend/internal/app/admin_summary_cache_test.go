package app

import "testing"

// The unique-guest distinct scans live in shared SWR caches now;
// summary aggregates, headline stats and the rates poll must all
// read the same correct numbers from them.
func TestCachedGuestCountersFeedAdminReports(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	totalGuestsCache = swrCache[int]{}
	guestsTodayCache = swrCache[int]{}
	defer func() {
		totalGuestsCache = swrCache[int]{}
		guestsTodayCache = swrCache[int]{}
	}()

	now := nowMs()
	yesterday := dayStart(now) - 1000
	if _, err := sqldb.Exec(
		"INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('s1','s','h','طاها','toranj',?,'s1',0)",
		now); err != nil {
		t.Fatal(err)
	}
	items := []struct {
		id, guest string
		at        int64
	}{
		{"i1", "guest-a", now},
		{"i2", "guest-a", now},
		{"i3", "guest-b", now},
		{"i4", "guest-c", yesterday},
	}
	for _, it := range items {
		if _, err := sqldb.Exec(
			"INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash, admin_item) VALUES (?,'s1','an',0.5,0.5,'g','',?,?,1)",
			it.id, it.at, it.guest); err != nil {
			t.Fatal(err)
		}
	}

	if err := refreshDashboardStats(); err != nil {
		t.Fatal(err)
	}
	agg, computedAt := cachedSummary()
	if computedAt == 0 {
		t.Fatal("snapshot computedAt = 0 after refresh")
	}
	if totalGuestsCache.value == nil || guestsTodayCache.value == nil {
		t.Fatal("summary did not prime both guest caches")
	}
	if got := cachedTotalGuests(); got != 3 {
		t.Fatalf("cachedTotalGuests = %d, want 3", got)
	}
	if got := cachedGuestsToday(); got != 2 {
		t.Fatalf("cachedGuestsToday = %d, want 2", got)
	}
	if got := adminStats().PeopleToday; got != 2 {
		t.Fatalf("adminStats.PeopleToday = %d, want 2", got)
	}
	rates := computeAdminRates()
	if rates.TotalGuests != 3 || rates.PeopleToday != 2 {
		t.Fatalf("rates guests = %d/%d, want 3/2", rates.TotalGuests, rates.PeopleToday)
	}
	if agg["totalGuests"] != float64(3) {
		t.Fatalf("summary totalGuests = %v, want 3", agg["totalGuests"])
	}
	if extra, ok := agg["extra"].(map[string]any); !ok || extra["guestsToday"] != float64(2) {
		t.Fatalf("summary extra = %+v, want GuestsToday 2", agg["extra"])
	}
}
