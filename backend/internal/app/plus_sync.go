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
	body, _ := json.Marshal(map[string]any{"rule": "getSellsPage", "data": map[string]any{"page": page, "period": "all", "product": "all", "query": nil}})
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

func handleAdminPlusSync(w http.ResponseWriter, r *http.Request) {
	if !adminSignedIn(r) {
		w.WriteHeader(404)
		return
	}
	acct := strings.TrimSpace(os.Getenv("DARAMET_PANEL_ACCT"))
	cookie := strings.TrimSpace(os.Getenv("DARAMET_PANEL_COOKIE"))
	if acct == "" && cookie == "" {
		bad(w, "Panel sync unavailable.", 503)
		return
	}
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("DARAMET_PANEL_BASE_URL")), "/")
	if base == "" {
		base = "https://panel.daramet.com"
	}
	client := &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	var sales []plusSaleIn
	fetched := 0
	for page := 1; page <= 100; page++ {
		ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
		data, ok := fetchPanelPage(ctx, client, base+"/core/agent.php", acct, cookie, page)
		cancel()
		if !ok {
			bad(w, "Panel request failed.", 502)
			return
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
	counts := importAndMatchPlusSales(r.Context(), sales)
	log.Printf("plus sync done: imported %d matched %d claimsApproved %d", counts.Imported, counts.Matched, counts.ClaimsApproved)
	if !counts.OK {
		bad(w, "Sales import failed.", 500)
		return
	}
	writeJSON(w, 200, struct {
		plusCounts
		Fetched int `json:"fetched"`
		Skipped int `json:"skipped"`
	}{counts, fetched, fetched - len(sales)})
}
