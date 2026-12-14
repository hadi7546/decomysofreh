package app

import "testing"

// The move window starts on the first press of «جابه‌جاش کن», not at
// placement, and later presses never extend it.
func TestMoveWindowStartsOnPress(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()

	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := sqldb.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	// Placed long ago; the window has not started yet.
	exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('p0','s','h','هانی','toranj',1,'p0',0)")
	exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at, guest_hash) VALUES ('i0','p0','an',0.5,0.5,'g','',1,'mine')")

	item := getItemForMove("i0")
	if item == nil || item.MoveStartedAt != nil {
		t.Fatalf("fresh item moveStartedAt = %v, want nil", item)
	}
	press := int64(1_000_000)
	if err := startMoveWindow("i0", press); err != nil {
		t.Fatal(err)
	}
	// A second press keeps the original stamp.
	if err := startMoveWindow("i0", press+30_000); err != nil {
		t.Fatal(err)
	}
	item = getItemForMove("i0")
	if item.MoveStartedAt == nil || *item.MoveStartedAt != press {
		t.Fatalf("moveStartedAt = %v, want %d", item.MoveStartedAt, press)
	}
	// The bootstrap reports the same stamp.
	_, _, started, ok := guestItemPlacedAt("p0", "mine")
	if !ok || started == nil || *started != press {
		t.Fatalf("bootstrap started = %v ok=%v, want %d", started, ok, press)
	}
}
