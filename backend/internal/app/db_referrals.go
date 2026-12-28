package app

import (
	"database/sql"
)

// ── Referrals ──────────────────────────────────────────────────────

type ReferralNode struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Design     string  `json:"design"`
	CreatedAt  int64   `json:"createdAt"`
	ReferrerID *string `json:"referrerId"`
	Gifts      int     `json:"gifts"`
}

// referralGraph: one node per logical sofreh (page-0 row), gifts = chain
// item count with reported=0, oldest first. Names/dates/counts only.
func referralGraph() []ReferralNode {
	rows, err := sqldbRead.Query(`
		WITH per AS MATERIALIZED (
			SELECT sofreh_id, COUNT(*) AS n FROM item WHERE reported = 0 GROUP BY sofreh_id
		)
		SELECT s.id, s.name, s.design, s.created_at AS createdAt, s.referrer_id AS referrerId,
			COALESCE(SUM(g.n), 0) AS gifts
		FROM sofreh s
		LEFT JOIN sofreh p ON p.group_id = s.id
		LEFT JOIN per g ON g.sofreh_id = p.id
		WHERE s.page = 0
		GROUP BY s.id
		ORDER BY s.created_at`)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := []ReferralNode{}
	for rows.Next() {
		var n ReferralNode
		var ref sql.NullString
		if err := rows.Scan(&n.ID, &n.Name, &n.Design, &n.CreatedAt, &ref, &n.Gifts); err != nil {
			continue
		}
		n.ReferrerID = nullStr(ref)
		out = append(out, n)
	}
	return out
}

type ReferralStats struct {
	Total    int `json:"total"`
	Referred int `json:"referred"`
	Direct   int `json:"direct"`
	Top      []struct {
		ID   string `json:"id"`
		Name string `json:"name"`
		N    int    `json:"n"`
	} `json:"top"`
}

// referralStats: page-0 rows are the logical sofrehs; referrer name from
// its chain's page 0. (Admin page SSR in Node; kept for /api/admin/data.)
func referralStats(limit int) ReferralStats {
	var st ReferralStats
	_ = sqldbRead.QueryRow("SELECT COUNT(*), COALESCE(SUM(referrer_id IS NOT NULL), 0) FROM sofreh WHERE page = 0").
		Scan(&st.Total, &st.Referred)
	st.Direct = st.Total - st.Referred
	st.Top = []struct {
		ID   string `json:"id"`
		Name string `json:"name"`
		N    int    `json:"n"`
	}{}
	rows, err := sqldbRead.Query(`
		SELECT s.referrer_id AS id, COALESCE(r.name, '') AS name, COUNT(*) AS n
		FROM sofreh s
		LEFT JOIN sofreh r ON r.id = s.referrer_id AND r.page = 0
		WHERE s.page = 0 AND s.referrer_id IS NOT NULL
		GROUP BY s.referrer_id
		ORDER BY n DESC, MAX(s.created_at) DESC
		LIMIT ?`, limit)
	if err != nil {
		return st
	}
	defer rows.Close()
	for rows.Next() {
		var t struct {
			ID   string `json:"id"`
			Name string `json:"name"`
			N    int    `json:"n"`
		}
		if err := rows.Scan(&t.ID, &t.Name, &t.N); err == nil {
			st.Top = append(st.Top, t)
		}
	}
	return st
}
