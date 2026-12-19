package app

import (
	"net/http"
	"strings"
)

// Admin view of email-recovery enrollment. Emails leave the server only
// masked; codes and wrapped keys never leave at all.

type adminRecoveryRow struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Username   *string `json:"username,omitempty"`
	Email      string  `json:"email"` // masked
	EnrolledAt int64   `json:"enrolledAt"`
	UpdatedAt  int64   `json:"updatedAt"`
	Deleted    bool    `json:"deleted"`
}

// GET /api/admin/recovery?q=&limit=&offset=
func handleAdminRecovery(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	if adminRateLimitedN(w, r, "admin-recovery", 600) {
		return
	}
	q, _ := queryParam(r, "q")
	q = truncateUTF16(strings.TrimSpace(strings.TrimPrefix(q, "@")), 100)
	limit := int(adminLimit(r, 50))
	offset := int(adminOffset(r))

	join := `FROM owner_recovery rec
		JOIN sofreh s ON (s.group_id = rec.group_id OR s.id = rec.group_id) AND s.page = 0`
	where := ""
	args := []any{}
	if q != "" {
		where = " WHERE s.username LIKE ? OR s.name LIKE ?"
		args = append(args, "%"+q+"%", "%"+q+"%")
	}

	var enrolled, sofrehs, matched int64
	_ = sqldbRead.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM owner_recovery").Scan(&enrolled)
	_ = sqldbRead.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM sofreh WHERE page = 0 AND deleted_at IS NULL").Scan(&sofrehs)
	_ = sqldbRead.QueryRowContext(r.Context(), "SELECT COUNT(*) "+join+where, args...).Scan(&matched)

	rows, err := sqldbRead.QueryContext(r.Context(), `
		SELECT s.id, s.name, s.username, rec.email, rec.created_at, rec.updated_at, s.deleted_at
		`+join+where+`
		ORDER BY rec.created_at DESC LIMIT ? OFFSET ?`,
		append(args, limit, offset)...)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer rows.Close()
	out := []adminRecoveryRow{}
	for rows.Next() {
		var row adminRecoveryRow
		var email string
		var deletedAt *int64
		if err := rows.Scan(&row.ID, &row.Name, &row.Username, &email, &row.EnrolledAt, &row.UpdatedAt, &deletedAt); err != nil {
			continue
		}
		row.Email = maskEmail(email)
		row.Deleted = deletedAt != nil
		out = append(out, row)
	}
	noStoreJSON(w, map[string]any{
		"enrolled": enrolled,
		"sofrehs":  sofrehs,
		"total":    matched,
		"rows":     out,
	})
}
