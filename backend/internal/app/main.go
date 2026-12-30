// Package app is the complete Go backend for the Yalda app (decomysofreh).
// Mirrors the Next.js/Node API routes with the SAME SQLite schema, so it can
// open a database created by the Node app (and vice versa).
//
// Config via env:
//
//	DATA_DIR (default ./data), UNLOCK_AT (default 2026-12-21T18:00:00+03:30),
//	PORT (default 3001), HIDDEN_SOFREHS, ADMIN_PATH, ADMIN_PASSWORD_HASH,
//	SITE_URL, S3_ENDPOINT/S3_BUCKET/S3_ACCESS_KEY/S3_SECRET_KEY/S3_PREFIX/
//	S3_REGION, UMAMI_URL/UMAMI_WEBSITE_ID/UMAMI_SHARE_SLUG.
package app

import (
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

var (
	dataDir     = envOr("DATA_DIR", "./data")
	host        = envOr("HOST", "127.0.0.1")
	port        = envOr("PORT", "3001")
	readOnly    = os.Getenv("READ_ONLY") == "1"
	adminPath   = os.Getenv("ADMIN_PATH")
	adminPwHash = os.Getenv("ADMIN_PASSWORD_HASH")
	siteURL     = envDefault("SITE_URL", "https://decomysofreh.ir")
	hidden      = map[string]bool{}
	unlockAtMs  int64

	// S3 read-mirror (s3.ts); all four of endpoint/bucket/keys plus an
	// http(s) endpoint enable it. Writes always stay on local disk.
	s3Endpoint  = strings.TrimRight(os.Getenv("S3_ENDPOINT"), "/")
	s3Bucket    = os.Getenv("S3_BUCKET")
	s3AccessKey = os.Getenv("S3_ACCESS_KEY")
	s3SecretKey = os.Getenv("S3_SECRET_KEY")
	s3Prefix    = strings.Trim(envDefault("S3_PREFIX", "yalda-uploads"), "/")
	s3Region    = envDefault("S3_REGION", "us-east-1")

	// Umami first-party proxy + admin stats (umami.ts / umami-proxy.ts).
	// Empty share slug => admin umami stats are always null.
	umamiURL       = strings.TrimRight(envDefault("UMAMI_URL", "https://umami.okcomp.ir"), "/")
	umamiWebsiteID = envDefault("UMAMI_WEBSITE_ID", "5bcb4c6c-78c9-43e4-8dfe-b404916d836f")
	umamiShareSlug = os.Getenv("UMAMI_SHARE_SLUG")
)

const (
	maxItems       = 35 // per physical page
	maxPic         = 1024 * 1024
	maxPicSealed   = maxPic + 1024 // sealed picture: plaintext cap + GCM tag
	maxVideoRaw    = 5 * 1024 * 1024
	maxVideoSealed = maxVideoRaw + 1024
	maxAudioRaw    = 5 * 1024 * 1024
	maxAudioSealed = maxAudioRaw + 1024
	moveWindowMs   = 60_000
	kdfIters       = 600_000
	sessionMs      = 30 * 24 * 60 * 60 * 1000
	adminSessionMs = 7 * 24 * 60 * 60 * 1000
	ownerMaxAge    = 30 * 24 * 60 * 60
	adminMaxAge    = 7 * 24 * 60 * 60
	guestMaxAge    = 365 * 24 * 60 * 60
	contactMaxAge  = 180 * 24 * 60 * 60
)

func envOr(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}

// envDefault mirrors Node's `process.env.X ?? d`: an explicitly empty value
// stays empty, only an unset variable falls back to the default.
func envDefault(k, d string) string {
	if v, ok := os.LookupEnv(k); ok {
		return v
	}
	return d
}

// globalHeaders mirrors next.config headers(): applied to every response,
// plus the API-only CSP. Handlers may still override Cache-Control etc.;
// nothing here sets it.
func globalHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "same-origin")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload")
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("Permissions-Policy", "camera=(self), microphone=(self), geolocation=()")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
		}
		next.ServeHTTP(w, r)
	})
}

// Run starts the backend server.
func Run() {
	for _, s := range strings.Split(os.Getenv("HIDDEN_SOFREHS"), ",") {
		if s = strings.TrimSpace(s); s != "" {
			hidden[s] = true
		}
	}
	// Sunset of Yalda night 1405: 30 Azar, 18:00 Tehran
	unlockAtMs = 1797863400000
	if v := os.Getenv("UNLOCK_AT"); v != "" {
		if t, err := time.Parse(time.RFC3339, v); err == nil {
			unlockAtMs = t.UnixMilli()
		} else if ms, err2 := strconv.ParseInt(v, 10, 64); err2 == nil {
			unlockAtMs = ms
		}
	}
	if err := openDB(); err != nil {
		log.Fatalf("db: %v", err)
	}

	warmStorageStats()
	if !readOnly {
		// Purge sofrehs whose one-day restore grace has passed:
		// once at startup, then hourly.
		go func() {
			purgeExpiredDeleted(nowMs())
			for range time.Tick(time.Hour) {
				purgeExpiredDeleted(nowMs())
			}
		}()
		// Load admin reports on demand. Starting them together fills the
		// SQLite read pool and competes with public requests at startup.
		startDarametPoller()
		startPlusSyncPoller()
	}
	mux := newServerMux()
	handler := requestCounter(globalHeaders(gzipMiddleware(mux)))
	if readOnly {
		// Phase-2 read routes only: refuse anything that could write.
		// /stats/api/send is a pure proxy POST (no DB/file writes).
		inner := handler
		handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodGet && r.Method != http.MethodHead && r.URL.Path != "/stats/api/send" {
				http.Error(w, "read-only", http.StatusMethodNotAllowed)
				return
			}
			inner.ServeHTTP(w, r)
		})
	}
	log.Printf("yalda-go listening on %s:%s data=%s unlockAt=%d readOnly=%v", host, port, dataDir, unlockAtMs, readOnly)
	// Header/idle timeouts only: no Read/WriteTimeout, so large file
	// uploads, voice downloads and OG rendering are never cut off.
	srv := &http.Server{
		Addr:              host + ":" + port,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	log.Fatal(srv.ListenAndServe())
}

func newServerMux() *http.ServeMux {
	mux := policyMux{http.NewServeMux()}
	// public
	mux.HandleFunc("POST /api/sofreh", handleCreateSofreh)
	mux.HandleFunc("GET /api/username/check", handleUsernameCheck)
	mux.HandleFunc("GET /api/owner/by-username", handleOwnerByUsername)
	mux.HandleFunc("GET /api/sofreh/{id}", handleGetSofreh)
	mux.HandleFunc("GET /api/sofreh/{id}/items", handleBoardItems)
	mux.HandleFunc("GET /api/sofreh/{id}/mine", handleMine)
	mux.HandleFunc("GET /api/sofreh/{id}/meta", handleSofrehMeta)
	mux.HandleFunc("POST /api/sofreh/{id}/items", handlePlaceItem)
	mux.HandleFunc("POST /api/sofreh/{id}/paid-order", handlePaidOrderCreate)
	mux.HandleFunc("POST /api/paid-order/{id}/claim", handlePaidOrderClaim)
	mux.HandleFunc("POST /api/paid-order/{id}/pay-click", handlePaidOrderPayClick)
	mux.HandleFunc("POST /api/gift-orders/{id}/gift-link", handleGiftOrderGiftLink)
	mux.HandleFunc("GET /api/gift/{token}", handleGiftStatus)
	mux.HandleFunc("POST /api/gift/{token}/redeem", handleGiftRedeem)
	mux.HandleFunc("GET /api/group-gift/{code}", handleGroupGiftStatus)
	mux.HandleFunc("POST /api/group-gift/{code}/claim", handleGroupGiftClaim)
	mux.HandleFunc("POST /api/item/{id}/move-start", handleMoveStart)
	mux.HandleFunc("PATCH /api/item/{id}", handleMoveItem)
	mux.HandleFunc("DELETE /api/item/{id}", handleDeleteItem)
	mux.HandleFunc("PATCH /api/item/{id}/letter", handleEditLetter)
	mux.HandleFunc("GET /api/sofreh/{id}/image", handleSofrehImage)
	mux.HandleFunc("GET /api/design/{key}", handleDesign)
	mux.HandleFunc("GET /api/item-art/{kind}", handleItemArt)
	mux.HandleFunc("GET /api/fal", handleFal)
	mux.HandleFunc("GET /api/status", func(w http.ResponseWriter, r *http.Request) {
		gate, retryAt := checkCreationGate()
		out := map[string]any{
			"full":       gate != gateOK,
			"hourlyFull": gate == gateHourlyFull,
			// The open page compares this with the sha baked into its
			// bundle and reloads itself after a deploy (version-check).
			"commitSha": commitSHA(),
			// Lets the home/owner UI hide paid sales while closed.
			"paidEnabled": paidItemsEnabled(),
		}
		if retryAt > 0 {
			out["retryAt"] = retryAt
		}
		// Per-visitor answers (blocked referrer, referral link) must
		// never enter a shared cache.
		refHost := r.URL.Query().Get("refHost")
		ref := r.URL.Query().Get("ref")
		if refHost != "" || ref != "" {
			w.Header().Set("Cache-Control", "private, no-store")
		} else {
			w.Header().Set("Cache-Control", "public, max-age=5, stale-while-revalidate=25")
		}
		// An admin referral link with slots left opens creation even
		// while the total or hourly cap is full.
		if ref != "" {
			remaining := referralRemaining(ref)
			out["referral"] = map[string]any{"valid": remaining > 0, "remaining": remaining}
			if remaining > 0 {
				out["full"] = false
				out["hourlyFull"] = false
				delete(out, "retryAt")
			}
		}
		// A visitor from a blocked site sees the capacity-full home page.
		if refHost != "" && referrerBlocked(refHost) {
			out["full"] = true
			out["hourlyFull"] = false
			delete(out, "retryAt")
		}
		writeJSON(w, 200, out)
	})
	mux.HandleFunc("POST /api/contact", handleContact)
	mux.HandleFunc("POST /api/diag/ping", handleDiagPing)
	mux.HandleFunc("POST /api/diag/report", handleDiagReport)
	mux.HandleFunc("GET /api/admin/diag", handleAdminDiag)
	mux.HandleFunc("GET /api/purchase-claims", handlePurchaseClaims)
	mux.HandleFunc("POST /api/purchase-claims", handlePurchaseClaimCreate)
	mux.HandleFunc("GET /api/tickets", handleMyTickets)
	mux.HandleFunc("POST /api/tickets/{id}/messages", handleTicketFollowUp)
	mux.HandleFunc("GET /api/username/resolve", handleUsernameResolve)
	mux.HandleFunc("GET /manifest.webmanifest", handleRootManifest)
	mux.HandleFunc("GET /s/{id}/manifest.webmanifest", handleManifest)
	mux.HandleFunc("GET /o/{id}", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/s/"+r.PathValue("id")+"/owner", http.StatusPermanentRedirect)
	})
	// owner
	mux.HandleFunc("GET /api/sofreh/{id}/owner", handleOwnerView)
	mux.HandleFunc("GET /api/sofreh/{id}/owner/login", handleOwnerLoginKDF)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/login", handleOwnerLogin)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/logout", handleOwnerLogout)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/password", handleOwnerPassword)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/hide-names", handleHideNames)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/rename", handleOwnerRename)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/design", handleOwnerDesign)
	mux.HandleFunc("GET /api/public-sofrehs", handlePublicSofrehs)
	mux.HandleFunc("GET /api/public-page", handlePublicPage)
	mux.HandleFunc("GET /api/report-1405", handleReport1405)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/public", handleOwnerPublic)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/cat-order", handleOwnerCatOrder)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/cat", handleOwnerCat)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/cat-position", handleOwnerCatPosition)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/username-share", handleOwnerUsernameShare)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/language", handleOwnerLanguage)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/snow-order", handleOwnerSnowOrder)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/bundle-order", handleOwnerBundleOrder)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/snow", handleOwnerSnow)
	mux.HandleFunc("GET /api/sofreh/{id}/owner/push", handleOwnerPush)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/push", handleOwnerPush)
	mux.HandleFunc("DELETE /api/sofreh/{id}/owner/push", handleOwnerPush)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/username", handleOwnerSetUsername)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/delete", handleOwnerDelete)
	mux.HandleFunc("POST /api/sofreh/{id}/owner/restore", handleOwnerRestore)
	mux.HandleFunc("GET /api/item/{id}/file", handleItemFile)
	mux.HandleFunc("GET /api/item/{id}/audio", handleItemAudio)
	mux.HandleFunc("GET /api/item/{id}/video", handleItemVideo)
	// admin (unauthenticated = empty 404, checked inside each handler)
	mux.HandleFunc("POST /api/admin/login", handleAdminLogin)
	mux.HandleFunc("POST /api/admin/logout", handleAdminLogout)
	mux.HandleFunc("POST /api/admin/read", handleAdminRead)
	mux.HandleFunc("POST /api/admin/file-upload", handleAdminFileUpload)
	mux.HandleFunc("POST /api/admin/audio", handleAdminAudio)
	mux.HandleFunc("POST /api/admin/carpet-theme", handleAdminCarpetTheme)
	mux.HandleFunc("POST /api/admin/paid-items", handleAdminPaidItems)
	mux.HandleFunc("POST /api/admin/paid-items-test", handleAdminPaidItemsTest)
	mux.HandleFunc("POST /api/admin/paid-prices", handleAdminPaidPrices)
	mux.HandleFunc("POST /api/admin/max-sofrehs", handleAdminMaxSofrehs)
	mux.HandleFunc("POST /api/admin/capacity", handleAdminCapacity)
	mux.HandleFunc("POST /api/admin/capacity/reset", handleAdminCapacityReset)
	mux.HandleFunc("POST /api/admin/blocked-referrers", handleAdminBlockedReferrers)
	mux.HandleFunc("GET /api/admin/inbox", handleInbox)
	mux.HandleFunc("POST /api/admin/contact-reply", handleAdminContactReply)
	mux.HandleFunc("POST /api/admin/contact-moderate", handleAdminContactModerate)
	mux.HandleFunc("GET /api/admin/guests", handleAdminGuests)
	mux.HandleFunc("GET /api/admin/sofreh-data", handleAdminSofrehData)
	mux.HandleFunc("GET /api/admin/search", handleAdminSearch)
	mux.HandleFunc("GET /api/admin/more", handleAdminMore)
	mux.HandleFunc("GET /api/admin/hour", handleAdminHour)
	mux.HandleFunc("GET /api/admin/hourly", handleAdminHourly)
	mux.HandleFunc("GET /api/admin/referral-graph", handleAdminReferralGraph)
	mux.HandleFunc("GET /api/admin/items", handleAdminItems)
	mux.HandleFunc("POST /api/admin/items", handleAdminItemsSave)
	mux.HandleFunc("POST /api/admin/items/{kind}/art", handleAdminItemArt)
	mux.HandleFunc("DELETE /api/admin/items/{kind}/art", handleAdminItemArt)
	mux.HandleFunc("GET /api/admin/paid-orders", handleAdminPaidOrders)
	mux.HandleFunc("GET /api/admin/payment-claims", handleAdminPaymentClaims)
	mux.HandleFunc("POST /api/admin/payment-claims", handleAdminPaymentClaimAction)
	mux.HandleFunc("GET /api/admin/donations", handleAdminDonations)
	mux.HandleFunc("GET /api/admin/users", handleAdminUsers)
	mux.HandleFunc("GET /api/admin/accounts", handleAdminAccounts)
	mux.HandleFunc("POST /api/admin/accounts", handleAdminAccounts)
	mux.HandleFunc("DELETE /api/admin/accounts", handleAdminAccounts)
	mux.HandleFunc("PATCH /api/admin/accounts", handleAdminAccounts)
	mux.HandleFunc("GET /api/admin/sessions", handleAdminSessions)
	mux.HandleFunc("DELETE /api/admin/sessions", handleAdminSessions)
	mux.HandleFunc("GET /api/admin/audit", handleAdminAudit)
	mux.HandleFunc("GET /api/admin/lookup", handleAdminLookup)
	mux.HandleFunc("POST /api/admin/ticket-workflow", handleTicketWorkflow)
	mux.HandleFunc("POST /api/admin/video", func(w http.ResponseWriter, r *http.Request) { adminToggle(w, r, "video_enabled", videoEnabled) })
	registerPlusSalesRoutes(mux)
	mux.HandleFunc("POST /api/admin/paid-orders", handleAdminPaidOrderUpdate)
	mux.HandleFunc("GET /api/admin/gifts", handleAdminGiftList)
	mux.HandleFunc("POST /api/admin/gifts", handleAdminGiftCreate)
	mux.HandleFunc("POST /api/admin/gifts/{id}/revoke", handleAdminGiftRevoke)
	mux.HandleFunc("GET /api/admin/group-gifts", handleAdminGroupGiftList)
	mux.HandleFunc("POST /api/admin/group-gifts", handleAdminGroupGiftCreate)
	mux.HandleFunc("POST /api/admin/group-gifts/{id}/close", handleAdminGroupGiftClose)
	mux.HandleFunc("GET /api/admin/referral-codes", handleAdminReferralCodes)
	mux.HandleFunc("POST /api/admin/referral-codes", handleAdminReferralCodeCreate)
	mux.HandleFunc("PATCH /api/admin/referral-codes/{id}", handleAdminReferralCodeUpdate)
	mux.HandleFunc("DELETE /api/admin/referral-codes/{id}", handleAdminReferralCodeDelete)
	mux.HandleFunc("GET /api/admin/umami", handleAdminUmami)
	mux.HandleFunc("GET /api/admin/data", handleAdminData)
	// page-data for the Next frontend (pagedata.go / pagedata_admin.go)
	mux.HandleFunc("GET /api/page/guest/{id}", handlePageGuest)
	mux.HandleFunc("GET /api/page/owner/{id}", handlePageOwner)
	mux.HandleFunc("GET /api/page/about", handlePageAbout)
	mux.HandleFunc("GET /api/config", handleConfig)
	mux.HandleFunc("GET /api/page/admin/session", handlePageAdminSession)
	mux.HandleFunc("GET /api/page/admin/summary", handlePageAdminSummary)
	mux.HandleFunc("GET /api/page/admin/sofrehs", handlePageAdminSofrehs)
	mux.HandleFunc("GET /api/page/admin/activity", handlePageAdminActivity)
	mux.HandleFunc("GET /api/page/admin/contacts", handlePageAdminContacts)
	mux.HandleFunc("GET /api/page/admin/orders", handlePageAdminOrders)
	mux.HandleFunc("GET /api/page/admin/settings", handlePageAdminSettings)
	mux.HandleFunc("GET /api/page/admin/gallery", handlePageAdminGallery)
	mux.HandleFunc("GET /api/page/admin/rates", handlePageAdminRates)
	// OG share image (og.go), same path Next's opengraph-image served
	mux.HandleFunc("GET /s/{id}/opengraph-image", handleOGImage)
	// umami first-party proxy
	mux.HandleFunc("GET /stats/script.js", handleUmamiScript)
	mux.HandleFunc("POST /stats/api/send", handleUmamiSend)

	return mux.ServeMux
}

func registerPlusSalesRoutes(mux interface {
	HandleFunc(string, func(http.ResponseWriter, *http.Request))
}) {
	mux.HandleFunc("POST /api/admin/plus-sales/sync", handleAdminPlusSync)
	mux.HandleFunc("POST /api/admin/plus-sales/import", handleAdminPlusSalesImport)
	mux.HandleFunc("GET /api/admin/plus-sales", handleAdminPlusSales)
}
