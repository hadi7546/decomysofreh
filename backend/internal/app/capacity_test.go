package app

import (
	"database/sql"
	"fmt"
	"testing"
)

// Sliding-window hourly cap with a reopen latch, exercised with a
// short window so refill (old creations aging out) is visible without
// waiting an hour. Quota 20, so the batch is 2 and the gate reopens
// only once the window drops to 18.
func TestHourlyWindowCap(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec("CREATE TABLE sofreh (id TEXT, page INTEGER, created_at INTEGER)"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)"); err != nil {
		t.Fatal(err)
	}
	now := int64(1_800_000_000_000)
	window := int64(60_000) // one minute stands in for the hour
	quota := 20
	insert := func(id string, page int, at int64) {
		if _, err := db.Exec("INSERT INTO sofreh VALUES (?, ?, ?)", id, page, at); err != nil {
			t.Fatal(err)
		}
	}
	gate := func(at int64) int64 { return hourlyGateIn(db, quota, at, window) }

	// 19 creations inside the window, one aged out, one continuation
	// page (page > 0 never counts): under quota, open.
	for i := 0; i < 19; i++ {
		insert(fmt.Sprint("s", i), 0, now-50_000+int64(i)*1_000)
	}
	insert("old", 0, now-70_000)
	insert("page2", 1, now-5_000)
	if got := hourlyGateIn(db, 0, now, window); got != 0 {
		t.Fatalf("quota 0 retry = %d, want 0 (unlimited)", got)
	}
	if got := gate(now); got != 0 {
		t.Fatalf("under quota retry = %d, want 0", got)
	}

	// The 20th creation fills the window: the gate latches shut and
	// the countdown runs until a batch of 2 has aged out, i.e. the
	// second-oldest creation (now-49s) leaves the window.
	insert("s19", 0, now-1_000)
	if got, want := gate(now), now+11_000; got != want {
		t.Fatalf("at quota retry = %d, want %d", got, want)
	}
	// One aging out (19 in window) does not reopen it: no flicker.
	if got := gate(now + 10_001); got == 0 {
		t.Fatal("latched gate reopened after a single slot freed")
	}
	// Two aged out (18 in window): reopens.
	if got := gate(now + 11_001); got != 0 {
		t.Fatalf("after batch aged out retry = %d, want 0", got)
	}
	// And it stays open while refilling through the band.
	// Admin reset: creations before the reset stop counting.
	for i := 0; i < 20; i++ {
		insert(fmt.Sprint("r", i), 0, now+20_000)
	}
	if got := gate(now + 20_000); got == 0 {
		t.Fatal("gate open at quota before reset")
	}
	if _, err := db.Exec("INSERT INTO settings VALUES ('hourly_reset_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", fmt.Sprint(now+20_000)); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("UPDATE settings SET value = '0' WHERE key = 'hourly_latched'"); err != nil {
		t.Fatal(err)
	}
	if got := gate(now + 20_000); got != 0 {
		t.Fatalf("after reset retry = %d, want 0", got)
	}
	insert("t0", 0, now+11_500)
	if got := gate(now + 11_500); got != 0 {
		t.Fatalf("refilling through band retry = %d, want 0", got)
	}
}
