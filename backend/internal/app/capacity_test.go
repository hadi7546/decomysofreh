package app

import (
	"database/sql"
	"fmt"
	"testing"
)

// Sliding-window hourly cap, exercised with a short window so refill
// (old creations aging out) is visible without waiting an hour.
func TestHourlyWindowCap(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec("CREATE TABLE sofreh (id TEXT, page INTEGER, created_at INTEGER)"); err != nil {
		t.Fatal(err)
	}
	now := int64(1_800_000_000_000)
	window := int64(60_000) // one minute stands in for the hour
	insert := func(id string, page int, at int64) {
		if _, err := db.Exec("INSERT INTO sofreh VALUES (?, ?, ?)", id, page, at); err != nil {
			t.Fatal(err)
		}
	}
	// Two creations inside the window, one aged out, one continuation
	// page (page > 0 never counts).
	insert("a", 0, now-50_000)
	insert("b", 0, now-10_000)
	insert("old", 0, now-70_000)
	insert("page2", 1, now-5_000)

	if got := hourlyRetryAtIn(db, 0, now, window); got != 0 {
		t.Fatalf("quota 0 retry = %d, want 0 (unlimited)", got)
	}
	if got := hourlyRetryAtIn(db, 3, now, window); got != 0 {
		t.Fatalf("under quota retry = %d, want 0", got)
	}
	// At quota: reopens when the oldest in-window creation ages out.
	if got := hourlyRetryAtIn(db, 2, now, window); got != now+10_000 {
		t.Fatalf("at quota retry = %d, want %d", got, now+10_000)
	}
	// Over quota (cap lowered after the fact): reopens only once
	// enough creations age out to drop below the quota.
	insert("c", 0, now-1_000)
	if got := hourlyRetryAtIn(db, 2, now, window); got != now+50_000 {
		t.Fatalf("over quota retry = %d, want %d", got, now+50_000)
	}
	// Refill: at the retry moment the window has room again.
	if got := hourlyRetryAtIn(db, 2, now+50_001, window); got != 0 {
		t.Fatalf("after refill retry = %d, want 0", got)
	}
	// No banking: a quiet spell grants no burst beyond the quota,
	// because only the window count matters.
	for i := 0; i < 5; i++ {
		insert(fmt.Sprint("burst", i), 0, now+3_600_000)
	}
	if got := hourlyRetryAtIn(db, 2, now+3_600_000, window); got == 0 {
		t.Fatal("burst past quota must be full")
	}
}
