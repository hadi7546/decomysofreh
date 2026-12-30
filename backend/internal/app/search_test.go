package app

import (
	"database/sql"
	"path/filepath"
	"testing"
)

// Named search aggregates only matching chains; the rows must still
// carry chain-wide counts (continuation pages included), the latest
// page id/hide-names, and correct totals past the end of a page.
func TestSearchSofrehsScoped(t *testing.T) {
	db, err := sql.Open("sqlite", "file:"+filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, q := range []string{
		`CREATE TABLE sofreh (id TEXT PRIMARY KEY, name TEXT, design TEXT, created_at INTEGER,
			group_id TEXT, page INTEGER NOT NULL DEFAULT 0, hide_names INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER)`,
		`CREATE TABLE item (id TEXT PRIMARY KEY, sofreh_id TEXT, created_at INTEGER,
			file_stored TEXT, audio_enc TEXT)`,
		// مهرگان: two pages, items on both, one voice + one file.
		`INSERT INTO sofreh VALUES ('a0','مهرگان','toranj',1000,'a0',0,0,NULL)`,
		`INSERT INTO sofreh VALUES ('a1','مهرگان','toranj',2000,'a0',1,1,NULL)`,
		// مهربان: single page, no items.
		`INSERT INTO sofreh VALUES ('b0','مهربان','kashan',3000,'b0',0,0,NULL)`,
		// unrelated, with items that must not leak into the counts.
		`INSERT INTO sofreh VALUES ('c0','زهرا','lori',4000,'c0',0,0,NULL)`,
		// مهرنوش: owner-deleted, hidden unless explicitly shown.
		`INSERT INTO sofreh VALUES ('d0','مهرنوش','toranj',5000,'d0',0,0,6000)`,
		`INSERT INTO item VALUES ('i1','a0',1500,NULL,'x')`,
		`INSERT INTO item VALUES ('i2','a1',2500,'f',NULL)`,
		`INSERT INTO item VALUES ('i3','a1',2600,NULL,NULL)`,
		`INSERT INTO item VALUES ('i4','c0',4500,NULL,NULL)`,
		`ALTER TABLE sofreh ADD COLUMN username TEXT`,
	} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	old := sqldbRead
	sqldbRead = db
	defer func() { sqldbRead = old }()

	total, rows, err := searchSofrehs("مهر", "all", false, 30, 0)
	if err != nil {
		t.Fatal(err)
	}
	if total != 2 || len(rows) != 2 {
		t.Fatalf("total=%d rows=%d, want 2/2", total, len(rows))
	}
	// Ordered by last activity: مهرگان (2600) before مهربان (3000 is
	// its creation, so مهربان is actually first).
	if rows[0].Name != "مهربان" || rows[1].Name != "مهرگان" {
		t.Fatalf("order = %s,%s", rows[0].Name, rows[1].Name)
	}
	m := rows[1]
	if m.ID != "a1" || m.Items != 3 || m.Pages != 2 || !m.HideNames || m.CreatedAt != 1000 || m.Last != 2600 {
		t.Fatalf("مهرگان row = %+v", m)
	}
	if rows[0].Items != 0 || rows[0].Pages != 1 {
		t.Fatalf("مهربان row = %+v", rows[0])
	}

	for filter, want := range map[string]int{"empty": 1, "multi": 1, "files": 1, "voice": 1, "full": 0, "upload": 0} {
		total, rows, err = searchSofrehs("مهر", filter, false, 30, 0)
		if err != nil || total != want || len(rows) != want {
			t.Fatalf("filter %s: total=%d rows=%d err=%v, want %d", filter, total, len(rows), err, want)
		}
	}

	// Past-the-end page still reports the total.
	total, rows, err = searchSofrehs("مهر", "all", false, 30, 30)
	if err != nil || total != 2 || len(rows) != 0 {
		t.Fatalf("offset page: total=%d rows=%d err=%v", total, len(rows), err)
	}
	// No match.
	total, rows, err = searchSofrehs("xyzqq", "all", false, 30, 0)
	if err != nil || total != 0 || len(rows) != 0 {
		t.Fatalf("no match: total=%d rows=%d err=%v", total, len(rows), err)
	}
	// Filter-only (empty q) still searches every live chain; the
	// deleted مهرنوش stays hidden by default in both shapes.
	total, rows, err = searchSofrehs("", "all", false, 30, 0)
	if err != nil || total != 3 || len(rows) != 3 {
		t.Fatalf("empty q: total=%d rows=%d err=%v", total, len(rows), err)
	}
	// Explicitly showing deleted brings it back, flagged.
	for _, q := range []string{"مهر", ""} {
		total, rows, err = searchSofrehs(q, "all", true, 30, 0)
		want := 3
		if q == "" {
			want = 4
		}
		if err != nil || total != want || len(rows) != want {
			t.Fatalf("showDeleted q=%q: total=%d rows=%d err=%v, want %d", q, total, len(rows), err, want)
		}
		found := false
		for _, r := range rows {
			if r.Name == "مهرنوش" {
				found = r.Deleted
			} else if r.Deleted {
				t.Fatalf("live sofreh flagged deleted: %+v", r)
			}
		}
		if !found {
			t.Fatalf("showDeleted q=%q: مهرنوش missing or unflagged in %+v", q, rows)
		}
	}
	// Recent list hides deleted too.
	for _, r := range recentSofrehs(30) {
		if r.Name == "مهرنوش" || r.Deleted {
			t.Fatalf("recent includes deleted: %+v", r)
		}
	}
}
