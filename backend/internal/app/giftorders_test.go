package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func giftReq(method, path, body, guest string) *http.Request {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	if guest != "" {
		r.AddCookie(&http.Cookie{Name: guestCookie, Value: guest})
	}
	return r
}

func decodeBody(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var d map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &d); err != nil {
		t.Fatalf("bad json %q: %v", rec.Body.String(), err)
	}
	return d
}

func TestGiftOrderLifecycle(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	t.Setenv("DARAMET_API_TOKEN", "")

	if _, err := sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, created_at, group_id, page) VALUES ('s1','s','h','هادی','toranj',1,'s1',0)"); err != nil {
		t.Fatal(err)
	}
	setSetting("paid_items_enabled", "1")
	plusURL := "https://daramet.com/decomysofreh/plus/laboo"
	productID := "plus-laboo-1"
	overrides := itemConfigOverrides()
	ov := overrides["beetroot"]
	ov.PlusURL = &plusURL
	ov.PlusProductID = &productID
	overrides["beetroot"] = ov
	saveItemConfigOverrides(overrides)

	// No Idempotency-Key, no order.
	rec := httptest.NewRecorder()
	r := giftReq("POST", "/api/sofreh/s1/gift-orders", `{"kind":"beetroot"}`, "guest-aaaaaaaaaaaaaaaaaaaaaaaaaa")
	r.SetPathValue("id", "s1")
	handleGiftOrderCreate(rec, r)
	if rec.Code != 400 {
		t.Fatalf("create without idempotency key = %d, want 400", rec.Code)
	}

	// Item without a Plus URL is not sellable via Plus.
	rec = httptest.NewRecorder()
	r = giftReq("POST", "/api/sofreh/s1/gift-orders", `{"kind":"tangerine"}`, "guest-aaaaaaaaaaaaaaaaaaaaaaaaaa")
	r.Header.Set("Idempotency-Key", "key-tangerine")
	r.SetPathValue("id", "s1")
	handleGiftOrderCreate(rec, r)
	if rec.Code != 409 {
		t.Fatalf("create without plusUrl = %d, want 409", rec.Code)
	}

	create := func(guest, key string) (map[string]any, int) {
		rec := httptest.NewRecorder()
		r := giftReq("POST", "/api/sofreh/s1/gift-orders", `{"kind":"beetroot"}`, guest)
		r.Header.Set("Idempotency-Key", key)
		r.SetPathValue("id", "s1")
		handleGiftOrderCreate(rec, r)
		return decodeBody(t, rec), rec.Code
	}
	created, code := create("guest-aaaaaaaaaaaaaaaaaaaaaaaaaa", "key-1")
	if code != 200 || created["productUrl"] != plusURL {
		t.Fatalf("create = %d %+v", code, created)
	}
	order := created["order"].(map[string]any)
	orderID, _ := order["id"].(string)
	token1, _ := created["token"].(string)
	if order["status"] != "pending" || order["channel"] != "plus" || order["amount"].(float64) != 50000 {
		t.Fatalf("order wrong: %+v", order)
	}

	// Replay: same order, rotated token, old token dead.
	replayed, code := create("guest-aaaaaaaaaaaaaaaaaaaaaaaaaa", "key-1")
	if code != 200 || replayed["order"].(map[string]any)["id"] != orderID || replayed["replayed"] != true {
		t.Fatalf("replay = %d %+v", code, replayed)
	}
	token := replayed["token"].(string)
	rec = httptest.NewRecorder()
	r = giftReq("GET", "/api/gift-orders/"+orderID, "", "")
	r.Header.Set("X-Order-Token", token1)
	r.SetPathValue("id", orderID)
	handleGiftOrderStatus(rec, r)
	if rec.Code != 404 {
		t.Fatalf("old token status = %d, want 404", rec.Code)
	}

	claim := func(id, tok, body string) (map[string]any, int) {
		rec := httptest.NewRecorder()
		r := giftReq("POST", "/api/gift-orders/"+id+"/claim", body, "")
		r.SetPathValue("id", id)
		handleGiftOrderClaim(rec, r)
		return decodeBody(t, rec), rec.Code
	}
	// Claim with email but no matching sale yet: manual_review, and
	// the delivery link alone never unlocks.
	d, code := claim(orderID, token, `{"token":"`+token+`","email":"Buyer@Example.com"}`)
	if code != 202 || d["status"] != "manual_review" {
		t.Fatalf("claim = %d %+v, want 202 manual_review", code, d)
	}
	if paidOrderUsable(orderID, token, "s1", "beetroot", hashToken("guest-aaaaaaaaaaaaaaaaaaaaaaaaaa")) {
		t.Fatal("manual_review order must not be usable")
	}

	// Admin imports the Plus sale; email + kind + amount>=floor matches.
	rec = httptest.NewRecorder()
	handleAdminPlusSalesImport(rec, adminReq("POST", "/api/admin/plus-sales/import",
		`{"sales":[{"ref":"PLUS-100","productId":"plus-laboo-1","kind":"beetroot","amount":50000,"email":"buyer@example.com"}]}`))
	d = decodeBody(t, rec)
	if rec.Code != 200 || d["imported"].(float64) != 1 || d["matched"].(float64) != 1 {
		t.Fatalf("import = %d %+v", rec.Code, d)
	}
	if got := getGiftOrder(orderID); got == nil || got.Status != "verified" {
		t.Fatalf("order after import = %+v, want verified", got)
	}

	// Redeem check does not burn; placement consume redeems once.
	rec = httptest.NewRecorder()
	r = giftReq("POST", "/api/gift-orders/"+orderID+"/redeem", `{"token":"`+token+`"}`, "")
	r.SetPathValue("id", orderID)
	handleGiftOrderRedeem(rec, r)
	if rec.Code != 200 {
		t.Fatalf("redeem check = %d", rec.Code)
	}
	if !consumePaidOrder(orderID, token, "s1", "beetroot", hashToken("guest-aaaaaaaaaaaaaaaaaaaaaaaaaa"), "item1") {
		t.Fatal("consume verified gift order failed")
	}
	if got := getGiftOrder(orderID); got.Status != "redeemed" || got.RedeemedAt == nil {
		t.Fatalf("after consume = %+v, want redeemed", got)
	}
	if consumePaidOrder(orderID, token, "s1", "beetroot", hashToken("guest-aaaaaaaaaaaaaaaaaaaaaaaaaa"), "item2") {
		t.Fatal("gift order redeemed twice")
	}

	// A second guest claiming the same purchase ref cannot reuse it.
	created2, code := create("guest-bbbbbbbbbbbbbbbbbbbbbbbbbb", "key-2")
	if code != 200 {
		t.Fatalf("create2 = %d %+v", code, created2)
	}
	order2ID := created2["order"].(map[string]any)["id"].(string)
	token2 := created2["token"].(string)
	d, code = claim(order2ID, token2, `{"token":"`+token2+`","ref":"PLUS-100","email":"buyer@example.com"}`)
	if code != 202 || d["status"] != "manual_review" {
		t.Fatalf("reuse claim = %d %+v, want manual_review", code, d)
	}
	if got := getGiftOrder(order2ID); got.Status == "verified" {
		t.Fatal("same sale verified two orders")
	}

	// Admin approve, then refund-mark.
	adminAction := func(id, action string) int {
		rec := httptest.NewRecorder()
		handleAdminGiftOrderAction(rec, adminReq("POST", "/api/admin/gift-orders",
			`{"id":"`+id+`","action":"`+action+`"}`))
		return rec.Code
	}
	if c := adminAction(order2ID, "approve"); c != 200 || getGiftOrder(order2ID).Status != "verified" {
		t.Fatalf("approve = %d status=%s", c, getGiftOrder(order2ID).Status)
	}
	if c := adminAction(order2ID, "refund"); c != 200 || getGiftOrder(order2ID).Status != "refunded" {
		t.Fatalf("refund = %d status=%s", c, getGiftOrder(order2ID).Status)
	}
	if c := adminAction(order2ID, "approve"); c != 409 {
		t.Fatalf("approve refunded = %d, want 409", c)
	}

	// Expired pending order closes lazily.
	if _, err := sqldb.Exec(`INSERT INTO paid_order
		(id, code, token_hash, sofreh_id, group_id, kind, amount, guest_hash, status, created_at, channel, expires_at)
		VALUES ('old1','YL-OLD001',?,'s1','s1','beetroot',50000,'g','pending',1,'plus',2)`, hashToken("tok-old")); err != nil {
		t.Fatal(err)
	}
	rec = httptest.NewRecorder()
	r = giftReq("GET", "/api/gift-orders/old1", "", "")
	r.Header.Set("X-Order-Token", "tok-old")
	r.SetPathValue("id", "old1")
	handleGiftOrderStatus(rec, r)
	if d := decodeBody(t, rec); d["order"].(map[string]any)["status"] != "expired" {
		t.Fatalf("expired order status = %+v", d)
	}
}

func TestPlusURLValidation(t *testing.T) {
	for u, want := range map[string]bool{
		"": true,
		"https://daramet.com/decomysofreh/plus/x": true,
		"https://www.daramet.com/plus/x":          true,
		"http://daramet.com/plus/x":               false,
		"https://evil.example/plus/x":             false,
		"https://daramet.com.evil.example/plus/x": false,
		"javascript:alert(1)":                     false,
	} {
		if got := validPlusURL(u); got != want {
			t.Errorf("validPlusURL(%q) = %v, want %v", u, got, want)
		}
	}
}

func TestGiftAutoMatchImportedSale(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	t.Setenv("DARAMET_API_TOKEN", "")
	now := nowMs()
	_, err := sqldb.Exec(`INSERT INTO paid_order (id,code,token_hash,sofreh_id,group_id,kind,amount,guest_hash,status,created_at,channel,daramet_product_id,expires_at)
		VALUES ('o1','YL-AAAAAA',?,'s1','s1','chocolate',50000,'g','claimed',?,'plus','EJK-827',?)`, hashToken("tok"), now-60000, now+86400000)
	if err != nil {
		t.Fatal(err)
	}
	_, err = sqldb.Exec(`INSERT INTO plus_sale (id,daramet_ref,product_id,kind,amount,purchased_at,created_at)
		VALUES ('sale1','ref-auto-1','EJK-827','chocolate',50000,?,?)`, now, now)
	if err != nil {
		t.Fatal(err)
	}
	if !tryVerifyGiftOrder(t.Context(), "o1") {
		t.Fatal("auto match failed")
	}
	if getGiftOrder("o1").Status != "verified" {
		t.Fatal("not verified")
	}
	// Same sale cannot verify a second order.
	_, _ = sqldb.Exec(`INSERT INTO paid_order (id,code,token_hash,sofreh_id,group_id,kind,amount,guest_hash,status,created_at,channel,daramet_product_id,expires_at)
		VALUES ('o2','YL-BBBBBB',?,'s1','s1','chocolate',50000,'g2','claimed',?,'plus','EJK-827',?)`, hashToken("tok2"), now-30000, now+86400000)
	if tryVerifyGiftOrder(t.Context(), "o2") {
		t.Fatal("sale reused")
	}
}

func TestAutoDonationRowAmbiguityIgnoresNoPayClick(t *testing.T) {
	oldDir, oldDB, oldRead := dataDir, sqldb, sqldbRead
	defer func() { dataDir, sqldb, sqldbRead = oldDir, oldDB, oldRead }()
	dataDir = t.TempDir()
	if err := openDB(); err != nil {
		t.Fatal(err)
	}
	defer sqldb.Close()
	defer sqldbRead.Close()
	now := nowMs()
	// Abandoned tap: claimed by auto-check, never clicked to Daramet.
	_, err := sqldb.Exec(`INSERT INTO paid_order (id,code,token_hash,sofreh_id,group_id,kind,amount,guest_hash,status,created_at,channel,daramet_product_id,expires_at)
		VALUES ('tap','YL-TAP111',?,'s1','s1','chocolate',50000,'g1','claimed',?,'plus','EJK-827',?)`, hashToken("t1"), now-600000, now+86400000)
	if err != nil {
		t.Fatal(err)
	}
	// Real buyer: clicked through to Daramet.
	_, err = sqldb.Exec(`INSERT INTO paid_order (id,code,token_hash,sofreh_id,group_id,kind,amount,guest_hash,status,created_at,channel,daramet_product_id,expires_at,pay_clicked_at)
		VALUES ('buyer','YL-BUY222',?,'s1','s1','chocolate',50000,'g2','claimed',?,'plus','EJK-827',?,?)`, hashToken("t2"), now-120000, now+86400000, now-110000)
	if err != nil {
		t.Fatal(err)
	}
	row := donationRow{ID: "999", Amount: 500000, Timestamp: now / 1000}
	if !autoDonationRowMatches(row, getGiftOrder("buyer")) {
		t.Fatal("buyer row should match despite abandoned tap")
	}
	if autoDonationRowMatches(row, getGiftOrder("tap")) {
		t.Fatal("abandoned tap must not match")
	}
	// A dearer purchase must not unlock the cheaper item product-less.
	dear := donationRow{ID: "1000", Amount: 1000000, Timestamp: now / 1000}
	if autoDonationRowMatches(dear, getGiftOrder("buyer")) {
		t.Fatal("100k row matched 50k order")
	}
}
