package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAdminRecoveryList(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()

	wrapped := `{"iv":"AAAAAAAAAAAAAAAA","ct":"` + strings.Repeat("A", 120) + `"}`
	for _, s := range [][3]string{{"s0", "طاها", "taha_2026"}, {"s1", "سارا", "sara_2026"}} {
		if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page, username) VALUES (?, 's', 'h', ?, 'toranj', 1, ?, 0, ?)",
			s[0], s[1], s[0], s[2]); err != nil {
			t.Fatal(err)
		}
	}
	if err := saveRecovery("s0", "taha@example.com", wrapped, recoveryCodeHash("ABCDEFGHJKMNPQRSTVWXYZ0123"[:26])); err != nil {
		t.Fatal(err)
	}

	call := func(url string, admin bool) (int, string) {
		req := httptest.NewRequest("GET", url, nil)
		if admin {
			req.AddCookie(&http.Cookie{Name: adminCookie, Value: newAdminSession()})
		}
		rec := httptest.NewRecorder()
		handleAdminRecovery(rec, req)
		return rec.Code, rec.Body.String()
	}

	if status, _ := call("/api/admin/recovery", false); status != 404 {
		t.Fatalf("unauthenticated status = %d, want 404", status)
	}
	status, body := call("/api/admin/recovery", true)
	if status != 200 {
		t.Fatalf("status = %d body %s", status, body)
	}
	if strings.Contains(body, "taha@example.com") {
		t.Fatalf("full email leaked: %s", body)
	}
	var out struct {
		Enrolled int64 `json:"enrolled"`
		Sofrehs  int64 `json:"sofrehs"`
		Total    int64 `json:"total"`
		Rows     []struct {
			Name     string  `json:"name"`
			Username *string `json:"username"`
			Email    string  `json:"email"`
		} `json:"rows"`
	}
	if err := json.Unmarshal([]byte(body), &out); err != nil {
		t.Fatal(err)
	}
	if out.Enrolled != 1 || out.Sofrehs != 2 || out.Total != 1 || len(out.Rows) != 1 {
		t.Fatalf("counts = %+v", out)
	}
	if out.Rows[0].Email != "ta***@example.com" || out.Rows[0].Username == nil || *out.Rows[0].Username != "taha_2026" {
		t.Fatalf("row = %+v", out.Rows[0])
	}
	if _, body := call("/api/admin/recovery?q=sara", true); !strings.Contains(body, `"total":0`) {
		t.Fatalf("search should miss: %s", body)
	}
	if _, body := call("/api/admin/recovery?q=@taha", true); !strings.Contains(body, `"total":1`) {
		t.Fatalf("search should hit: %s", body)
	}
}
