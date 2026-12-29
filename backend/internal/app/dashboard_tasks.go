package app

// DashboardTasks contains counts only. Claims, payment orders and support
// threads are different queues and can refer to the same purchase.
type DashboardTasks struct {
	Unanswered int   `json:"unanswered"`
	Orders     int   `json:"orders"`
	Claims     int   `json:"claims"`
	Pending    int   `json:"pending"`
	Failed     int   `json:"failed"`
	Reported   int   `json:"reported"`
	Today      int64 `json:"today"`
	Yesterday  int64 `json:"yesterday"`
	DiskUsed   *int  `json:"diskUsed"`
}

// Only call this through the shared short-lived rates cache. Apply the
// inbox's own order classification once per candidate, before aggregation.
func dashboardTasks(today int64) *DashboardTasks {
	var q DashboardTasks
	err := sqldbRead.QueryRow(`WITH candidates AS MATERIALIZED (
 SELECT (`+orderRelatedExpr+`) AS is_order, `+ticketUnansweredExpr+` AS unanswered
 FROM contact WHERE archived_at IS NULL AND `+ticketOpenExpr+`
 )
 SELECT COUNT(*) FILTER (WHERE NOT is_order AND unanswered),COUNT(*) FILTER (WHERE is_order),
 (SELECT COUNT(*) FROM payment_claim WHERE status='pending'),
 (SELECT COUNT(*) FROM paid_order WHERE status IN ('pending','claimed')),
 (SELECT COUNT(*) FROM paid_order WHERE status IN ('expired','rejected','refunded')),
 (SELECT COUNT(DISTINCT COALESCE(s.group_id,s.id)) FROM item i JOIN sofreh s ON s.id=i.sofreh_id
  WHERE i.reported=1 AND s.deleted_at IS NULL),
 (SELECT COALESCE(SUM(amount),0) FROM paid_order WHERE status IN ('verified','used') AND created_at>=? AND created_at<?),
 (SELECT COALESCE(SUM(amount),0) FROM paid_order WHERE status IN ('verified','used') AND created_at>=? AND created_at<?)
 FROM candidates`, today, today+dayMs, today-dayMs, today).Scan(&q.Unanswered, &q.Orders, &q.Claims, &q.Pending, &q.Failed, &q.Reported, &q.Today, &q.Yesterday)
	if err != nil {
		return nil
	}
	q.DiskUsed = dashboardDiskUsed(dataDir)
	return &q
}
