package app

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"
)

type panelPage struct {
	Total *int `json:"total_records"`
	Items []struct {
		Ref     any    `json:"ref_id"`
		Email   string `json:"buyer_email"`
		Amount  int64  `json:"amount"`
		Product string `json:"product_id"`
		Paid    int64  `json:"payment_time"`
	} `json:"items"`
}

func fetchPanelPage(ctx context.Context, client *http.Client, url, acct, cookie string, page int) (panelPage, bool) {
	var result panelPage
	body, _ := json.Marshal(map[string]any{"rule": "getSellsPage", "data": map[string]any{"page": page, "period": "all", "product": "", "query": ""}})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return result, false
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", acct)
	if cookie == "" {
		cookie = "acct=" + acct
	}
	req.Header.Set("Cookie", cookie)
	resp, err := client.Do(req)
	if err != nil {
		log.Printf("plus sync page %d: request error", page)
		return result, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		log.Printf("plus sync page %d: panel status %d", page, resp.StatusCode)
		return result, false
	}
	dec := json.NewDecoder(resp.Body)
	dec.UseNumber()
	if dec.Decode(&result) != nil || dec.Decode(new(any)) != io.EOF || result.Items == nil || result.Total == nil || *result.Total < 0 {
		log.Printf("plus sync page %d: unexpected panel response shape", page)
		return result, false
	}
	log.Printf("plus sync page %d: %d items, total %d", page, len(result.Items), *result.Total)
	return result, true
}

// syncPlusSales fetches every panel sales page and imports/matches.
// status is an HTTP status for the admin handler: 200, 503 (no panel
// credentials configured), 502 (panel request failed) or 500.
func syncPlusSales(ctx context.Context) (counts plusCounts, fetched, skipped, status int) {
	acct := strings.TrimSpace(os.Getenv("DARAMET_PANEL_ACCT"))
	cookie := strings.TrimSpace(os.Getenv("DARAMET_PANEL_COOKIE"))
	if acct == "" && cookie == "" {
		return counts, 0, 0, 503
	}
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("DARAMET_PANEL_BASE_URL")), "/")
	if base == "" {
		base = "https://panel.daramet.com"
	}
	client := &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	var sales []plusSaleIn
	for page := 1; page <= 100; page++ {
		pageCtx, cancel := context.WithTimeout(ctx, 90*time.Second)
		data, ok := fetchPanelPage(pageCtx, client, base+"/core/agent.php", acct, cookie, page)
		cancel()
		if !ok {
			return counts, fetched, fetched - len(sales), 502
		}
		fetched += len(data.Items)
		for _, item := range data.Items {
			ref, _ := item.Ref.(string)
			if n, ok := item.Ref.(json.Number); ok {
				ref = n.String()
			}
			ref = strings.TrimSpace(ref)
			email := strings.TrimSpace(item.Email)
			if ref == "" || email == "" || item.Amount <= 0 {
				continue
			}
			sales = append(sales, plusSaleIn{Ref: ref, Email: email, ProductID: strings.TrimSpace(item.Product), Amount: item.Amount, PurchasedAt: item.Paid * 1000})
		}
		if len(data.Items) == 0 || fetched >= *data.Total {
			break
		}
	}
	log.Printf("plus sync: fetched %d, importing %d", fetched, len(sales))
	counts = importAndMatchPlusSales(ctx, sales)
	log.Printf("plus sync done: imported %d matched %d claimsApproved %d", counts.Imported, counts.Matched, counts.ClaimsApproved)
	if !counts.OK {
		return counts, fetched, fetched - len(sales), 500
	}
	return counts, fetched, fetched - len(sales), 200
}

func handleAdminPlusSync(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	counts, fetched, skipped, status := syncPlusSales(r.Context())
	switch status {
	case 503:
		bad(w, "Panel sync unavailable.", 503)
	case 502:
		bad(w, "Panel request failed.", 502)
	case 500:
		bad(w, "Sales import failed.", 500)
	default:
		writeJSON(w, 200, struct {
			plusCounts
			Fetched int `json:"fetched"`
			Skipped int `json:"skipped"`
		}{counts, fetched, skipped})
	}
}

// startPlusSyncPoller syncs Daramet Plus sales every 5 minutes when
// panel credentials are configured. First run 30s after startup so it
// does not compete with boot work.
func startPlusSyncPoller() {
	if strings.TrimSpace(os.Getenv("DARAMET_PANEL_ACCT")) == "" && strings.TrimSpace(os.Getenv("DARAMET_PANEL_COOKIE")) == "" {
		log.Printf("plus sync poller: no panel credentials, disabled")
		return
	}
	go func() {
		time.Sleep(30 * time.Second)
		for {
			if _, _, _, status := syncPlusSales(context.Background()); status != 200 {
				log.Printf("plus sync poller: sync failed with status %d", status)
			}
			time.Sleep(5 * time.Minute)
		}
	}()
}
