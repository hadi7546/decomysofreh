package app

import (
	"database/sql"
	"encoding/json"
	"strings"
	"testing"
)

func scanFake(senderID any) ContactMessage {
	c, err := scanContact(func(dest ...any) error {
		*(dest[0].(*string)) = "id1"
		*(dest[1].(*string)) = ""
		*(dest[2].(*sql.NullString)) = sql.NullString{}
		*(dest[3].(*string)) = "سلام"
		*(dest[4].(*int)) = 0
		*(dest[5].(*int64)) = 1
		*(dest[6].(*sql.NullString)) = sql.NullString{}
		*(dest[7].(*sql.NullInt64)) = sql.NullInt64{}
		if senderID == nil {
			*(dest[8].(*int)) = 0
			*(dest[9].(*sql.NullString)) = sql.NullString{}
			*(dest[10].(*sql.NullString)) = sql.NullString{}
		} else {
			*(dest[8].(*int)) = 1
			*(dest[9].(*sql.NullString)) = sql.NullString{String: senderID.(string), Valid: true}
			*(dest[10].(*sql.NullString)) = sql.NullString{String: senderID.(string) + "fullhash", Valid: true}
		}
		*(dest[11].(*sql.NullString)) = sql.NullString{}
		return nil
	})
	if err != nil {
		panic(err)
	}
	return c
}

func TestSenderIDTag(t *testing.T) {
	a := scanFake("a1b2c3d4")
	b := scanFake("a1b2c3d4")
	other := scanFake("ffee0011")
	if a.SenderID == nil || *a.SenderID != "#a1b2c3d4" {
		t.Fatalf("sender id = %v, want #a1b2c3d4", a.SenderID)
	}
	if *a.SenderID != *b.SenderID {
		t.Fatal("same hash must give same id")
	}
	if *a.SenderID == *other.SenderID {
		t.Fatal("different hash must give different id")
	}
	none := scanFake(nil)
	if none.SenderID != nil {
		t.Fatalf("missing hash must give null, got %v", *none.SenderID)
	}
	raw, _ := json.Marshal(a)
	if !strings.Contains(string(raw), `"sender_id":"#a1b2c3d4"`) {
		t.Fatalf("payload missing short id: %s", raw)
	}
	rawNone, _ := json.Marshal(none)
	if !strings.Contains(string(rawNone), `"sender_id":null`) {
		t.Fatalf("payload must carry null sender_id: %s", rawNone)
	}
}
