package app

import (
	"database/sql"
	"fmt"
	"testing"
)

// childrenOf: direct children only, newest first, deleted included
// and marked, item counts across continuation pages, cap 50.
func TestChildrenOf(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, q := range []string{
		"CREATE TABLE sofreh (id TEXT, group_id TEXT, page INTEGER, name TEXT, username TEXT, created_at INTEGER, deleted_at INTEGER, referrer_id TEXT)",
		"CREATE TABLE item (id TEXT, sofreh_id TEXT)",
	} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	ins := func(id string, page int, name string, username any, at int64, deleted any, referrer any) {
		group := id
		if page > 0 {
			group = "child1"
		}
		if _, err := db.Exec("INSERT INTO sofreh VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
			id, group, page, name, username, at, deleted, referrer); err != nil {
			t.Fatal(err)
		}
	}
	ins("parent", 0, "والد", nil, 100, nil, nil)
	ins("child1", 0, "فرزند یک", "childone", 300, nil, "parent")
	ins("child1p2", 1, "فرزند یک", nil, 310, nil, nil)
	ins("child2", 0, "فرزند دو", nil, 200, 999, "parent")
	ins("grand", 0, "نوه", nil, 400, nil, "child1")
	ins("other", 0, "دیگری", nil, 500, nil, nil)
	for _, it := range [][2]string{{"i1", "child1"}, {"i2", "child1p2"}, {"i3", "child1p2"}} {
		if _, err := db.Exec("INSERT INTO item VALUES (?, ?)", it[0], it[1]); err != nil {
			t.Fatal(err)
		}
	}

	rows := childrenOf(db, "parent")
	if len(rows) != 2 {
		t.Fatalf("children = %d, want 2: %v", len(rows), rows)
	}
	if rows[0]["id"] != "child1" || rows[1]["id"] != "child2" {
		t.Fatalf("order = %v, %v; want child1, child2 (newest first)", rows[0]["id"], rows[1]["id"])
	}
	if rows[0]["username"] != "childone" || rows[0]["items"] != 3 || rows[0]["deleted"] != false {
		t.Fatalf("child1 = %v", rows[0])
	}
	if _, ok := rows[1]["username"]; ok {
		t.Fatalf("child2 should have no username: %v", rows[1])
	}
	if rows[1]["deleted"] != true || rows[1]["items"] != 0 {
		t.Fatalf("child2 = %v", rows[1])
	}
	if got := childrenOf(db, "other"); len(got) != 0 {
		t.Fatalf("other children = %v, want none", got)
	}

	for i := 0; i < 60; i++ {
		ins(fmt.Sprintf("bulk%02d", i), 0, "انبوه", nil, int64(1000+i), nil, "parent")
	}
	if got := childrenOf(db, "parent"); len(got) != 50 {
		t.Fatalf("capped children = %d, want 50", len(got))
	}
}
