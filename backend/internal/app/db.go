package app

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/scrypt"
	_ "modernc.org/sqlite"
)

// sqldb is the single-connection write pool: every INSERT/UPDATE/DELETE
// and the reads inside atomic sections (placement, cap re-check,
// migration) go through it, so writes stay serialized like Node's
// DatabaseSync. sqldbRead is a separate read-only pool (mode=ro +
// query_only); WAL lets its connections read concurrently with the
// writer, so page/admin reads no longer queue behind writes or behind
// each other. A read-pool query starts a fresh snapshot, so it sees
// every write committed before it began.
var (
	sqldb     *sql.DB
	sqldbRead *sql.DB
)

func uploadDir() string { return filepath.Join(dataDir, "uploads") }
func fileDir() string   { return filepath.Join(dataDir, "files") }
func audioDir() string  { return filepath.Join(dataDir, "audio") }
func videoDir() string  { return filepath.Join(dataDir, "video") }

func openDB() error {
	if readOnly {
		// Phase-2: open the live DB read-only. Skip MkdirAll/DDL/UPDATE
		// entirely so startup cannot write or contend for the write lock.
		// mode=ro still reads fresh WAL frames via the shared -shm/-wal
		// (volume must be mounted rw for -shm updates; the DB connection
		// itself cannot write: mode=ro + query_only).
		dsn := "file:" + filepath.Join(dataDir, "sofreh.db") +
			"?mode=ro&_pragma=busy_timeout(5000)&_pragma=query_only(1)&_pragma=foreign_keys(1)"
		db, err := sql.Open("sqlite", dsn)
		if err != nil {
			return err
		}
		db.SetMaxOpenConns(1)
		sqldb = db
		sqldbRead = db
		var n int
		return db.QueryRow("SELECT count(*) FROM sofreh").Scan(&n)
	}
	for _, dir := range []string{uploadDir(), fileDir(), audioDir(), videoDir()} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
	}
	db, err := sql.Open("sqlite", filepath.Join(dataDir, "sofreh.db"))
	if err != nil {
		return err
	}
	db.SetMaxOpenConns(1) // serialize like Node's DatabaseSync
	sqldb = db
	_, err = db.Exec(`
		PRAGMA busy_timeout = 5000;
		PRAGMA journal_mode = WAL;
		PRAGMA foreign_keys = ON;
		PRAGMA secure_delete = ON;
		CREATE TABLE IF NOT EXISTS sofreh (
			id TEXT PRIMARY KEY,
			owner_salt TEXT NOT NULL,
			owner_hash TEXT NOT NULL,
			name TEXT NOT NULL,
			design TEXT NOT NULL,
			image TEXT,
			created_at INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS item (
			id TEXT PRIMARY KEY,
			sofreh_id TEXT NOT NULL REFERENCES sofreh(id),
			kind TEXT NOT NULL,
			x REAL NOT NULL,
			y REAL NOT NULL,
			guest TEXT NOT NULL,
			message TEXT NOT NULL,
			fal_id INTEGER,
			reported INTEGER NOT NULL DEFAULT 0,
			guest_hash TEXT,
			created_at INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS session (
			token_hash TEXT PRIMARY KEY,
			sofreh_id TEXT NOT NULL REFERENCES sofreh(id),
			expires_at INTEGER NOT NULL
		);
		CREATE INDEX IF NOT EXISTS item_sofreh ON item (sofreh_id, created_at);
		CREATE TABLE IF NOT EXISTS contact (
			id TEXT PRIMARY KEY,
			contact TEXT NOT NULL,
			message TEXT NOT NULL,
			read INTEGER NOT NULL DEFAULT 0,
			created_at INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS contact_message (
			id TEXT PRIMARY KEY,
			contact_id TEXT NOT NULL REFERENCES contact(id),
			sender TEXT NOT NULL,
			message TEXT NOT NULL,
			created_at INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS contact_block (
			sender_hash TEXT,
			username TEXT,
			created_at INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS admin_session (
			token_hash TEXT PRIMARY KEY,
			expires_at INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS settings (
			key TEXT PRIMARY KEY,
			value TEXT NOT NULL
		);
		CREATE TABLE IF NOT EXISTS paid_order (
			id TEXT PRIMARY KEY,
			code TEXT NOT NULL UNIQUE,
			token_hash TEXT NOT NULL,
			sofreh_id TEXT NOT NULL,
			group_id TEXT NOT NULL,
			kind TEXT NOT NULL,
			amount INTEGER NOT NULL,
			guest_hash TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'pending',
			created_at INTEGER NOT NULL,
			claimed_at INTEGER,
			item_id TEXT
		);
		CREATE TABLE IF NOT EXISTS plus_sale (
			id TEXT PRIMARY KEY,
			daramet_ref TEXT NOT NULL UNIQUE,
			product_id TEXT,
			kind TEXT,
			amount INTEGER NOT NULL DEFAULT 0,
			buyer_email_hash TEXT,
			purchased_at INTEGER,
			matched_order_id TEXT,
			created_at INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS admin_user (
			username TEXT PRIMARY KEY,
			password_hash TEXT NOT NULL,
			created_at INTEGER NOT NULL,
			enabled INTEGER NOT NULL DEFAULT 1
		);
		CREATE TABLE IF NOT EXISTS owner_recovery (
			group_id TEXT PRIMARY KEY,
			email TEXT NOT NULL,
			wrapped_key TEXT NOT NULL,
			code_hash TEXT NOT NULL,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS dashboard_stats (
			id INTEGER PRIMARY KEY CHECK (id = 1),
			payload TEXT NOT NULL,
			computed_at INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS push_subscription (
			endpoint TEXT PRIMARY KEY,
			group_id TEXT NOT NULL,
			p256dh TEXT NOT NULL,
			auth TEXT NOT NULL,
			created_at INTEGER NOT NULL
		);
		CREATE INDEX IF NOT EXISTS push_subscription_group ON push_subscription (group_id);
		CREATE TABLE IF NOT EXISTS diag_report (
			id TEXT PRIMARY KEY,
			code TEXT NOT NULL,
			payload TEXT NOT NULL,
			ip_hash TEXT NOT NULL,
			country TEXT NOT NULL DEFAULT '',
			ua TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS referral_code (
			id TEXT PRIMARY KEY,
			code TEXT NOT NULL UNIQUE,
			label TEXT NOT NULL DEFAULT '',
			capacity INTEGER NOT NULL,
			used INTEGER NOT NULL DEFAULT 0,
			enabled INTEGER NOT NULL DEFAULT 1,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL,
			last_used_at INTEGER
		);
	`)
	if err != nil {
		return err
	}
	// Later columns (ALTER fails harmlessly once they exist), in the same
	// order db.ts adds them: E2E, paging, file attach, sealed voice notes,
	// support replies, referral source, hide-names.
	for _, col := range []string{
		"sofreh ADD COLUMN kdf_salt TEXT",
		"sofreh ADD COLUMN pub_key TEXT",
		"sofreh ADD COLUMN wrapped_key TEXT",
		"item ADD COLUMN enc TEXT",
		"sofreh ADD COLUMN group_id TEXT",
		"sofreh ADD COLUMN page INTEGER NOT NULL DEFAULT 0",
		"item ADD COLUMN file_name TEXT",
		"item ADD COLUMN file_stored TEXT",
		"item ADD COLUMN file_size INTEGER",
		"item ADD COLUMN file_type TEXT",
		"item ADD COLUMN audio_stored TEXT",
		"item ADD COLUMN audio_enc TEXT",
		"item ADD COLUMN video_stored TEXT",
		"item ADD COLUMN video_enc TEXT",
		"item ADD COLUMN file_enc TEXT",
		"item ADD COLUMN enc_append TEXT",
		"item ADD COLUMN message_append TEXT",
		"contact ADD COLUMN reply TEXT",
		"contact ADD COLUMN reply_at INTEGER",
		"contact ADD COLUMN sender_hash TEXT",
		"contact ADD COLUMN telegram TEXT",
		"sofreh ADD COLUMN referrer_id TEXT",
		"sofreh ADD COLUMN hide_names INTEGER NOT NULL DEFAULT 0",
		"item ADD COLUMN admin_item INTEGER NOT NULL DEFAULT 0",
		"sofreh ADD COLUMN creator_hash TEXT",
		"contact ADD COLUMN sofreh_id TEXT",
		"contact ADD COLUMN closed_at INTEGER",
		"contact ADD COLUMN archived_at INTEGER",
		"sofreh ADD COLUMN deleted_at INTEGER",
		"item ADD COLUMN move_started_at INTEGER",
		"sofreh ADD COLUMN referral_code_id TEXT",
		"sofreh ADD COLUMN username TEXT",
		"sofreh ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0",
		"sofreh ADD COLUMN username_share INTEGER NOT NULL DEFAULT 1",
		"sofreh ADD COLUMN language TEXT NOT NULL DEFAULT 'fa'",
		"sofreh ADD COLUMN cat_paid INTEGER NOT NULL DEFAULT 0",
		"sofreh ADD COLUMN cat INTEGER NOT NULL DEFAULT 0",
		"sofreh ADD COLUMN cat_position TEXT NOT NULL DEFAULT 'top-left'",
		"sofreh ADD COLUMN cat_movable INTEGER NOT NULL DEFAULT 1",
		"sofreh ADD COLUMN cat_x REAL",
		"sofreh ADD COLUMN cat_y REAL",
		"sofreh ADD COLUMN snow_paid INTEGER NOT NULL DEFAULT 0",
		"sofreh ADD COLUMN snow_enabled INTEGER NOT NULL DEFAULT 0",
		"admin_session ADD COLUMN username TEXT",
		"paid_order ADD COLUMN pay_clicked_at INTEGER",
		"paid_order ADD COLUMN channel TEXT NOT NULL DEFAULT 'donation'",
		"paid_order ADD COLUMN idempotency_key TEXT",
		"paid_order ADD COLUMN daramet_product_id TEXT",
		"paid_order ADD COLUMN daramet_ref TEXT",
		"paid_order ADD COLUMN buyer_email_hash TEXT",
		"paid_order ADD COLUMN expires_at INTEGER",
		"paid_order ADD COLUMN redeemed_at INTEGER",
		"paid_order ADD COLUMN refunded_at INTEGER",
	} {
		_, _ = db.Exec("ALTER TABLE " + col)
	}
	// Admin placements are exempt from one-item-per-guest, so the
	// unique index only covers regular guest items. Rebuilt each
	// startup (32k rows, milliseconds) so existing databases migrate
	// from the original full index.
	var itemGuestSQL string
	_ = db.QueryRow("SELECT sql FROM sqlite_master WHERE type='index' AND name='item_guest'").Scan(&itemGuestSQL)
	if !strings.Contains(itemGuestSQL, "admin_item") {
		if _, err = db.Exec("DROP INDEX IF EXISTS item_guest"); err != nil {
			return err
		}
		if _, err = db.Exec("CREATE UNIQUE INDEX item_guest ON item (sofreh_id, guest_hash) WHERE admin_item = 0"); err != nil {
			return err
		}
	}
	for _, idx := range []string{
		"CREATE INDEX IF NOT EXISTS contact_sender ON contact (sender_hash, created_at)",
		"CREATE INDEX IF NOT EXISTS contact_message_ticket ON contact_message (contact_id, created_at)",
		"CREATE INDEX IF NOT EXISTS sofreh_referrer ON sofreh (referrer_id)",
		"CREATE INDEX IF NOT EXISTS sofreh_owner_username ON sofreh(COALESCE(group_id,id),page) WHERE username IS NOT NULL AND deleted_at IS NULL",
		"CREATE INDEX IF NOT EXISTS sofreh_public ON sofreh(created_at DESC,id) WHERE is_public=1 AND page=0 AND deleted_at IS NULL",
		"CREATE INDEX IF NOT EXISTS sofreh_group ON sofreh (group_id)",
		"CREATE INDEX IF NOT EXISTS item_created ON item (created_at)",
		// Covering indexes for the admin aggregates: without them every
		// dashboard load full-scans item (wide rows: sealed letters and
		// voice payloads) several times over.
		"CREATE INDEX IF NOT EXISTS item_guest_hash ON item (guest_hash, created_at, guest)",
		"CREATE INDEX IF NOT EXISTS item_created_guest ON item (created_at, guest_hash)",
		"CREATE INDEX IF NOT EXISTS item_kind ON item (kind)",
		"CREATE INDEX IF NOT EXISTS item_chain ON item (sofreh_id, created_at, (file_stored IS NOT NULL), (audio_enc IS NOT NULL))",
		"CREATE INDEX IF NOT EXISTS item_files ON item (sofreh_id) WHERE file_stored IS NOT NULL",
		// Partial index for the voice-note count: without INDEXED BY
		// the planner scans the wide item_chain index instead
		// (~360ms at 96k items vs ~2ms here).
		"CREATE INDEX IF NOT EXISTS item_audio ON item (sofreh_id) WHERE audio_enc IS NOT NULL",
		"CREATE UNIQUE INDEX IF NOT EXISTS paid_order_idem ON paid_order (guest_hash, idempotency_key) WHERE idempotency_key IS NOT NULL",
		"CREATE UNIQUE INDEX IF NOT EXISTS paid_order_daramet_ref ON paid_order (daramet_ref) WHERE daramet_ref IS NOT NULL AND daramet_ref <> ''",
		"CREATE INDEX IF NOT EXISTS paid_order_item ON paid_order(item_id) WHERE item_id IS NOT NULL",
		"CREATE INDEX IF NOT EXISTS paid_order_created ON paid_order(created_at)",
		"CREATE INDEX IF NOT EXISTS paid_order_channel_status ON paid_order (channel, status, created_at)",
		"CREATE INDEX IF NOT EXISTS sofreh_page_created ON sofreh (page, created_at, group_id)",
		// Covering index for the public page's total count: without it
		// COUNT(page=0) table-looks-up every wide sofreh row (~300ms).
		"CREATE INDEX IF NOT EXISTS sofreh_page_deleted ON sofreh (page, deleted_at)",
		"CREATE INDEX IF NOT EXISTS sofreh_creator ON sofreh (creator_hash, created_at)",
		"CREATE INDEX IF NOT EXISTS sofreh_referral_code ON sofreh (referral_code_id)",
		// Admin gallery list: without it the planner walks every
		// page-0 sofreh checking image (~0.7s at 45k sofrehs).
		"CREATE INDEX IF NOT EXISTS sofreh_gallery ON sofreh (created_at DESC) WHERE image IS NOT NULL AND page = 0",
		// Admin users list groups page-0 rows by creator.
		"CREATE INDEX IF NOT EXISTS sofreh_page_creator ON sofreh (page, creator_hash, created_at)",
		"CREATE UNIQUE INDEX IF NOT EXISTS sofreh_username ON sofreh (username) WHERE username IS NOT NULL AND page = 0",
	} {
		if _, err := db.Exec(idx); err != nil {
			return err
		}
	}
	// Ticket threads: every contact row is a ticket; its messages live in
	// contact_message. The old backfill ran on every startup and, for
	// tickets created after threads existed (opening message already in
	// contact_message under a random id), inserted a second copy of the
	// opening message (id||':u') and of the first admin reply (id||':a').
	// Delete those duplicates first: a backfill row whose real twin exists
	// with the same timestamp (addContact/replyContact stamp both rows
	// with one now). A sole backfill row (pre-thread ticket) stays.
	if _, err = db.Exec(`DELETE FROM contact_message WHERE id = contact_id || ':u'
		AND EXISTS (SELECT 1 FROM contact c JOIN contact_message m
			ON m.contact_id = c.id AND m.sender = 'user'
			AND m.created_at = c.created_at AND m.id != c.id || ':u'
			WHERE c.id = contact_message.contact_id)`); err != nil {
		return err
	}
	if _, err = db.Exec(`DELETE FROM contact_message WHERE id = contact_id || ':a'
		AND EXISTS (SELECT 1 FROM contact c JOIN contact_message m
			ON m.contact_id = c.id AND m.sender = 'admin'
			AND m.created_at = COALESCE(c.reply_at, c.created_at) AND m.id != c.id || ':a'
			WHERE c.id = contact_message.contact_id)`); err != nil {
		return err
	}
	// Backfill only tickets that have no thread yet (pre-thread rows):
	// the opening message, plus the admin reply when one was already sent
	// and no admin bubble exists.
	if _, err = db.Exec(`INSERT OR IGNORE INTO contact_message (id, contact_id, sender, message, created_at)
		SELECT id || ':u', id, 'user', message, created_at FROM contact
		WHERE NOT EXISTS (SELECT 1 FROM contact_message WHERE contact_id = contact.id)`); err != nil {
		return err
	}
	if _, err = db.Exec(`INSERT OR IGNORE INTO contact_message (id, contact_id, sender, message, created_at)
		SELECT id || ':a', id, 'admin', reply, COALESCE(reply_at, created_at) FROM contact
		WHERE reply IS NOT NULL AND reply != ''
		AND NOT EXISTS (SELECT 1 FROM contact_message WHERE contact_id = contact.id AND sender = 'admin')`); err != nil {
		return err
	}
	// Archive support tickets opened before 2026-12-17 (Tehran): Hadi
	// asked to hide the old ones from admin (backed up on the server
	// first); today's tickets stay visible. Rows are never deleted, and
	// a new user follow-up un-archives its ticket (addTicketMessage).
	if _, err = db.Exec(`UPDATE contact SET archived_at = ? WHERE archived_at IS NULL AND created_at < ?
		AND NOT EXISTS (SELECT 1 FROM contact_message WHERE contact_id = contact.id AND created_at >= ?)`,
		nowMs(), int64(1797453000000), int64(1797453000000)); err != nil {
		return err
	}
	// existing sofrehs are single-page groups of their own
	if _, err = db.Exec("UPDATE sofreh SET group_id = id, page = 0 WHERE group_id IS NULL"); err != nil {
		return err
	}
	// Read pool, opened only after the write pool created the file and
	// switched it to WAL: mode=ro connections then read fresh WAL
	// frames concurrently with the writer (the volume is mounted rw,
	// so they can maintain the shared -shm index).
	// cache_size: the 2MB default page cache thrashes on the admin
	// aggregates (121MB DB, ~35MB of indexes); 8MB per read
	// connection keeps the hot indexes resident. temp_store keeps
	// GROUP BY temp b-trees off disk.
	dsn := "file:" + filepath.Join(dataDir, "sofreh.db") +
		"?mode=ro&_pragma=busy_timeout(5000)&_pragma=query_only(1)&_pragma=foreign_keys(1)" +
		"&_pragma=cache_size(-8192)&_pragma=temp_store(2)"
	rdb, err := sql.Open("sqlite", dsn)
	if err != nil {
		return err
	}
	rdb.SetMaxOpenConns(4)
	var n int
	if err := rdb.QueryRow("SELECT count(*) FROM sofreh").Scan(&n); err != nil {
		return err
	}
	sqldbRead = rdb
	// Migrate once on writable startup, never on a polling request.
	ensureGiftSchema()
	ensurePaymentClaimSchema()
	ensureGroupGiftSchema()
	return nil
}

func nowMs() int64 { return time.Now().UnixMilli() }

func newID() string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func newHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func newToken() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return b64u(b)
}

func hashToken(token string) string {
	h := sha256.Sum256([]byte(token))
	return hex.EncodeToString(h[:])
}

// scrypt with Node's defaults: N=16384, r=8, p=1, 32-byte key.
// Every call passes the bounded semaphore in guard.go.
func scryptHash(secret, saltHex string) ([]byte, error) {
	return scryptHashCtx(context.Background(), secret, saltHex)
}

func scryptHashCtx(ctx context.Context, secret, saltHex string) ([]byte, error) {
	salt, err := hex.DecodeString(saltHex)
	if err != nil {
		return nil, err
	}
	return scryptKeyCtx(ctx, secret, salt, 32)
}

func scryptKeyCtx(ctx context.Context, secret string, salt []byte, keyLen int) ([]byte, error) {
	release, err := acquireScrypt(ctx)
	if err != nil {
		return nil, err
	}
	defer release()
	return scrypt.Key([]byte(secret), salt, 16384, 8, 1, keyLen)
}

// scryptKeyCtxAdmin is scryptKeyCtx on the admin-only lane (guard.go),
// used solely for admin password verification.
func scryptKeyCtxAdmin(ctx context.Context, secret string, salt []byte, keyLen int) ([]byte, error) {
	release, err := acquireAdminScrypt(ctx)
	if err != nil {
		return nil, err
	}
	defer release()
	return scrypt.Key([]byte(secret), salt, 16384, 8, 1, keyLen)
}

type Keys struct {
	KdfSalt    string `json:"kdfSalt"`
	AuthKey    string `json:"authKey"`
	PubKey     string `json:"pubKey"`
	WrappedKey string `json:"wrappedKey"`
}

type Sofreh struct {
	ID            string   `json:"id"`
	Username      *string  `json:"username"`
	Name          string   `json:"name"`
	Design        string   `json:"design"`
	Image         *string  `json:"image"`
	PubKey        *string  `json:"pubKey"`
	HideNames     bool     `json:"hideNames"`
	Public        bool     `json:"public"`
	UsernameShare bool     `json:"usernameShare"`
	Language      string   `json:"language"`
	CatPaid       bool     `json:"catPaid"`
	Cat           bool     `json:"cat"`
	CatPosition   string   `json:"catPosition"`
	CatMovable    bool     `json:"catMovable"`
	CatX          *float64 `json:"catX"`
	CatY          *float64 `json:"catY"`
	Snow          bool     `json:"snow"`
	SnowPaid      bool     `json:"snowPaid"`
	SnowEnabled   bool     `json:"snowEnabled"`
}

// ── Settings + sofreh cap ──────────────────────────────────────────

func getSetting(key string) *string { return getSettingOn(sqldbRead, key) }

func getSettingOn(db *sql.DB, key string) *string {
	var v string
	if err := db.QueryRow("SELECT value FROM settings WHERE key = ?", key).Scan(&v); err != nil {
		return nil
	}
	return &v
}

func setSetting(key, value string) {
	_, _ = sqldb.Exec("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value)
}

// File attach / voice notes are on unless the admin turned them off.
func fileUploadEnabled() bool {
	v := getSetting("file_upload_enabled")
	return v == nil || *v != "0"
}

func audioEnabled() bool {
	v := getSetting("audio_enabled")
	return v == nil || *v != "0"
}
func videoEnabled() bool {
	v := getSetting("video_enabled")
	return v == nil || *v != "0"
}

// Video messages (پیام ویدیویی) are public on all sofrehs (Hadi,
// 2026-12-21); the admin video_enabled toggle still gates them.
func videoEnabledForSofreh(_ string) bool {
	return videoEnabled()
}

// Carpet-matched page background is off unless the admin turned it on.
func carpetThemeEnabled() bool {
	v := getSetting("carpet_theme_enabled")
	return v != nil && *v == "1"
}

// Paid gifts are off unless the admin turned them on.
func paidItemsEnabled() bool {
	v := getSetting("paid_items_enabled")
	return v != nil && *v == "1"
}

// Admin-only test mode for paid gifts: on unless the admin turned it
// off, so Hadi can test the real Daramet flow on his own sofreh while
// the public toggle above stays off. Only a valid admin session ever
// sees the items through this path.
func paidAdminTestEnabled() bool {
	v := getSetting("paid_items_admin_test_enabled")
	return v == nil || *v != "0"
}

// normalizeHost reduces a pasted URL or hostname to a bare host:
// lowercase, no scheme, path, port, leading www. or trailing dot.
func normalizeHost(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	if i := strings.Index(s, "://"); i >= 0 {
		s = s[i+3:]
	}
	if i := strings.IndexAny(s, "/?#"); i >= 0 {
		s = s[:i]
	}
	if i := strings.LastIndex(s, ":"); i >= 0 {
		s = s[:i]
	}
	s = strings.TrimSuffix(s, ".")
	s = strings.TrimPrefix(s, "www.")
	return s
}

// blockedReferrerEntry is one admin-listed host with its toggle state.
type blockedReferrerEntry struct {
	Host    string `json:"host"`
	Enabled bool   `json:"enabled"`
}

// parseBlockedReferrers reads settings.blocked_referrers: one host per
// line (or comma separated). A leading "!" marks a host whose toggle is
// off: it stays listed but blocks nobody. Plain hosts are on, so lists
// saved before toggles existed keep blocking exactly as before.
func parseBlockedReferrers(raw string) []blockedReferrerEntry {
	out := []blockedReferrerEntry{}
	seen := map[string]bool{}
	for _, part := range strings.FieldsFunc(raw, func(r rune) bool { return r == '\n' || r == ',' }) {
		part = strings.TrimSpace(part)
		enabled := true
		if strings.HasPrefix(part, "!") {
			enabled = false
			part = strings.TrimSpace(part[1:])
		}
		if h := normalizeHost(part); h != "" && !seen[h] {
			seen[h] = true
			out = append(out, blockedReferrerEntry{Host: h, Enabled: enabled})
		}
	}
	return out
}

func serializeBlockedReferrers(entries []blockedReferrerEntry) string {
	lines := make([]string, 0, len(entries))
	for _, e := range entries {
		if e.Enabled {
			lines = append(lines, e.Host)
		} else {
			lines = append(lines, "!"+e.Host)
		}
	}
	return strings.Join(lines, "\n")
}

func blockedReferrerEntries() []blockedReferrerEntry {
	raw := getSetting("blocked_referrers")
	if raw == nil {
		return []blockedReferrerEntry{}
	}
	return parseBlockedReferrers(*raw)
}

// blockedReferrers is the enabled hosts whose visitors may not create a
// sofreh. Empty list blocks nobody.
func blockedReferrers() []string {
	var out []string
	for _, e := range blockedReferrerEntries() {
		if e.Enabled {
			out = append(out, e.Host)
		}
	}
	return out
}

// referrerBlocked reports whether a client-reported referrer host is on
// the blocklist, matching the host itself and its subdomains. The host
// comes from the browser (document.referrer), so this is a soft signal,
// not a security boundary.
func referrerBlocked(host string) bool {
	h := normalizeHost(host)
	if h == "" {
		return false
	}
	for _, b := range blockedReferrers() {
		if h == b || strings.HasSuffix(h, "."+b) {
			return true
		}
	}
	return false
}

// Total logical sofrehs (continuation pages share a group_id, count once).
func logicalSofrehCount() int { return logicalSofrehCountOn(sqldbRead) }

func logicalSofrehCountOn(db *sql.DB) int {
	var n int
	err := db.QueryRow("SELECT (SELECT COUNT(DISTINCT group_id) FROM sofreh WHERE group_id IS NOT NULL) + (SELECT COUNT(*) FROM sofreh WHERE group_id IS NULL)").Scan(&n)
	if err != nil {
		return 0
	}
	return n
}

// Sofreh cap, admin-editable (settings.max_sofrehs). Default 3000;
// 0 = unlimited; missing/invalid/negative/non-integer -> 3000.
func maxSofrehs() int { return maxSofrehsOn(sqldbRead) }

func maxSofrehsOn(db *sql.DB) int {
	raw := getSettingOn(db, "max_sofrehs")
	if raw == nil {
		return 3000
	}
	// JS Number(raw): "" and whitespace-only are 0
	s := strings.TrimSpace(*raw)
	if s == "" {
		return 0
	}
	n, err := strconv.ParseFloat(s, 64)
	if err != nil || math.IsNaN(n) || math.IsInf(n, 0) || n != math.Trunc(n) || n < 0 {
		return 3000
	}
	return int(n)
}

func sofrehCapReached() bool { return sofrehCapReachedOn(sqldbRead) }

// sofrehCapReachedOn: createSofreh re-checks on the write pool inside
// createMu, so the count it compares against cannot lag a concurrent
// create that just committed.
func sofrehCapReachedOn(db *sql.DB) bool {
	cap := maxSofrehsOn(db)
	return cap > 0 && logicalSofrehCountOn(db) >= cap
}

// Home-page variant: count cached 30s, cap read fresh (db.ts
// sofrehCapReachedCached).
var (
	capCacheMu    sync.Mutex
	capCacheAt    int64
	capCacheCount int
	capCacheSet   bool
)

func sofrehCapReachedCached() bool {
	cap := maxSofrehs()
	if cap == 0 {
		return false
	}
	capCacheMu.Lock()
	defer capCacheMu.Unlock()
	if !capCacheSet || nowMs()-capCacheAt > 30_000 {
		capCacheAt = nowMs()
		capCacheCount = logicalSofrehCount()
		capCacheSet = true
	}
	return capCacheCount >= cap
}

// ── Sofreh creation / referral ─────────────────────────────────────

// errCapReached: createSofreh refused because the logical-sofreh cap is
// full (handler maps it to 409 with the FULL string).
var errCapReached = errors.New("sofreh cap reached")

// errHourlyFull: createSofreh refused because the rolling-hour
// creation cap is full (capacity.go).
var errHourlyFull = errors.New("hourly creation cap reached")

// createMu makes the cap re-check + insert atomic against concurrent
// creates (Node gets this from its synchronous section after scrypt).
var createMu sync.Mutex

// The server only ever sees authKey (derived in the browser), never the
// password or the private key. Order per spec §9: cap check, scrypt, then
// a synchronous cap re-check + insert.
func createSofreh(name, design string, image *string, k Keys, referrerID *string, creatorHash, referralCode string, username *string, public bool) (string, error) {
	// An admin referral link with slots left bypasses both caps; the
	// slot itself is claimed atomically in the transaction below.
	if referralRemaining(referralCode) == 0 {
		if gate, _ := checkCreationGate(); gate == gateTotalFull {
			return "", errCapReached
		}
	}
	id := newID()
	salt := newHex(16)
	hash, err := scryptHash(k.AuthKey, salt)
	if err != nil {
		return "", err
	}
	createMu.Lock()
	defer createMu.Unlock()
	// Authoritative caps inside createMu: both counts run in the same
	// transaction as the insert, so concurrent creates can never
	// overshoot the total or the hourly cap.
	tx, err := sqldb.Begin()
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	now := nowMs()
	referralCodeID, claimed := claimReferralCode(tx, referralCode, now)
	var referralCodeArg any
	if claimed {
		referralCodeArg = referralCodeID
	}
	if !claimed {
		if cap := maxSofrehs(); cap > 0 {
			var n int
			err = tx.QueryRow("SELECT (SELECT COUNT(DISTINCT group_id) FROM sofreh WHERE group_id IS NOT NULL) + (SELECT COUNT(*) FROM sofreh WHERE group_id IS NULL)").Scan(&n)
			if err != nil {
				return "", err
			}
			if n >= cap {
				return "", errCapReached
			}
		}
		if hourlyGateIn(tx, hourlyCap(), now, hourlyWindowMs) > 0 {
			return "", errHourlyFull
		}
	}
	_, err = tx.Exec(
		"INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, kdf_salt, pub_key, wrapped_key, group_id, page, referrer_id, creator_hash, referral_code_id, username, is_public) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)",
		id, salt, hex.EncodeToString(hash), name, design, image, now, k.KdfSalt, k.PubKey, k.WrappedKey, id, referrerID, creatorHash, referralCodeArg, username, public)
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		if username != nil && strings.Contains(err.Error(), "UNIQUE") {
			return "", errUsernameTaken
		}
		return "", err
	}
	return id, nil
}

// resolveReferrer: a ?from= value naming an existing sofreh (any page)
// resolves to that chain's logical id; anything else (non-string, empty,
// >64 chars, hidden, unknown) is not a referral. Never an error.
func resolveReferrer(from any) *string {
	s, ok := from.(string)
	if !ok || s == "" || len(s) > 64 || hidden[s] {
		return nil
	}
	var k string
	if err := sqldbRead.QueryRow("SELECT COALESCE(group_id, id) FROM sofreh WHERE id = ?", s).Scan(&k); err != nil {
		return nil
	}
	if hidden[k] {
		return nil
	}
	return &k
}

type ownerKeysRow struct {
	KdfSalt    *string `json:"kdfSalt"`
	WrappedKey *string `json:"wrappedKey"`
}

func ownerKeys(id string) *ownerKeysRow {
	if hidden[id] {
		return nil
	}
	var kdf, wrapped sql.NullString
	err := sqldbRead.QueryRow("SELECT kdf_salt, wrapped_key FROM sofreh WHERE id = ?", id).Scan(&kdf, &wrapped)
	if err != nil {
		return nil
	}
	return &ownerKeysRow{nullStr(kdf), nullStr(wrapped)}
}

func nullStr(ns sql.NullString) *string {
	if ns.Valid {
		return &ns.String
	}
	return nil
}

func nullInt(ni sql.NullInt64) *int64 {
	if ni.Valid {
		return &ni.Int64
	}
	return nil
}

// migrateSofreh seals every plaintext message of the whole group to the new
// key and switches the group to the new keys (mirrors db.ts migrateSofreh).
func migrateSofreh(id string, k Keys) error {
	salt := newHex(16)
	groupID := groupIDOfOn(sqldb, id)
	if groupID == "" {
		groupID = id
	}
	hash, err := scryptHash(k.AuthKey, salt)
	if err != nil {
		return err
	}
	plain := func() ([]struct {
		ID, Message string
	}, error) {
		rows, err := sqldb.Query("SELECT id, message FROM item WHERE sofreh_id IN (SELECT id FROM sofreh WHERE group_id = ? OR id = ?) AND enc IS NULL", groupID, groupID)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		var out []struct {
			ID, Message string
		}
		for rows.Next() {
			var r struct {
				ID, Message string
			}
			if err := rows.Scan(&r.ID, &r.Message); err != nil {
				return nil, err
			}
			out = append(out, r)
		}
		return out, rows.Err()
	}
	var apply func(withKeys bool) error
	apply = func(withKeys bool) error {
		rows, err := plain()
		if err != nil {
			return err
		}
		sealed := make([][2]string, 0, len(rows))
		for _, r := range rows {
			s, err := sealMessage(k.PubKey, r.Message)
			if err != nil {
				return err
			}
			sealed = append(sealed, [2]string{r.ID, s})
		}
		tx, err := sqldb.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()
		if withKeys {
			if _, err := tx.Exec("UPDATE sofreh SET owner_salt = ?, owner_hash = ?, kdf_salt = ?, pub_key = ?, wrapped_key = ? WHERE group_id = ? OR id = ?",
				salt, hex.EncodeToString(hash), k.KdfSalt, k.PubKey, k.WrappedKey, groupID, groupID); err != nil {
				return err
			}
		}
		for _, s := range sealed {
			if _, err := tx.Exec("UPDATE item SET enc = ?, message = '' WHERE id = ? AND enc IS NULL", s[1], s[0]); err != nil {
				return err
			}
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		// a guest may have posted plaintext while we sealed; seal the late ones too
		late, err := plain()
		if err != nil {
			return err
		}
		if len(late) > 0 {
			return apply(false)
		}
		return nil
	}
	if err := apply(true); err != nil {
		return err
	}
	_, _ = sqldb.Exec("PRAGMA wal_checkpoint(TRUNCATE)")
	return nil
}

func scanSofreh(scan func(...any) error) (*Sofreh, error) {
	var s Sofreh
	var image, pub, username sql.NullString
	var hide, share, snowPaid, snowEnabled, catMovable int
	var catX, catY sql.NullFloat64
	var language sql.NullString
	if err := scan(&s.ID, &username, &s.Name, &s.Design, &image, &pub, &hide, &share, &s.Public, &language, &snowPaid, &snowEnabled, &s.CatPaid, &s.Cat, &s.CatPosition, &catMovable, &catX, &catY); err != nil {
		return nil, err
	}
	s.Username = nullStr(username)
	s.Image = nullStr(image)
	s.PubKey = nullStr(pub)
	s.HideNames = hide != 0
	s.UsernameShare = share != 0
	s.SnowPaid = snowPaid != 0
	s.SnowEnabled = snowEnabled != 0
	s.Snow = s.SnowPaid && s.SnowEnabled
	s.CatMovable = catMovable != 0
	if catX.Valid && catY.Valid {
		x, y := catX.Float64, catY.Float64
		s.CatX, s.CatY = &x, &y
	}
	if !validCatPosition(s.CatPosition) {
		s.CatPosition = "top-left"
	}
	s.Language = "fa"
	if language.Valid && language.String == "en" {
		s.Language = "en"
	}
	return &s, nil
}

const sofrehCols = "id, username, name, design, image, pub_key, hide_names, username_share, is_public, language, snow_paid, snow_enabled, cat_paid, cat, cat_position, cat_movable, cat_x, cat_y"

func getSofreh(id string) *Sofreh {
	if hidden[id] {
		return nil
	}
	s, err := scanSofreh(sqldbRead.QueryRow("SELECT "+sofrehCols+" FROM sofreh WHERE id = ? AND deleted_at IS NULL", id).Scan)
	if err != nil {
		return nil
	}
	return s
}

func groupIDOf(id string) string { return groupIDOfOn(sqldbRead, id) }

func groupIDOfOn(db *sql.DB, id string) string {
	var g sql.NullString
	if err := db.QueryRow("SELECT group_id FROM sofreh WHERE id = ?", id).Scan(&g); err != nil {
		return ""
	}
	if g.Valid {
		return g.String
	}
	return ""
}

// sofrehPages: all pages of the logical sofreh this id belongs to, in page
// order (a row whose group_id is still NULL is its own single-page group).
func sofrehPages(id string) []Sofreh { return sofrehPagesOn(sqldbRead, id) }

func sofrehPagesOn(db *sql.DB, id string) []Sofreh {
	groupID := groupIDOfOn(db, id)
	if groupID == "" {
		groupID = id
	}
	rows, err := db.Query("SELECT "+sofrehCols+" FROM sofreh WHERE (group_id = ? OR id = ?) AND deleted_at IS NULL ORDER BY page ASC, created_at ASC", groupID, groupID)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var out []Sofreh
	for rows.Next() {
		s, err := scanSofreh(rows.Scan)
		if err != nil {
			continue
		}
		out = append(out, *s)
	}
	return out
}

// createContinuation: a new physical page for the same logical sofreh;
// copies the owner keys (E2E decryption keeps working) and hide_names;
// referrer_id stays NULL.
func createContinuation(s Sofreh) (string, error) {
	var ownerSalt, ownerHash string
	var kdf, pub, wrapped, group sql.NullString
	var catPaid, cat, catMovable bool
	var catPosition sql.NullString
	var catX, catY sql.NullFloat64
	var hide, snowPaid, snowEnabled int
	var language sql.NullString
	err := sqldb.QueryRow("SELECT owner_salt, owner_hash, kdf_salt, pub_key, wrapped_key, group_id, hide_names, language, snow_paid, snow_enabled, cat_paid, cat, cat_position, cat_movable, cat_x, cat_y FROM sofreh WHERE id = ?", s.ID).
		Scan(&ownerSalt, &ownerHash, &kdf, &pub, &wrapped, &group, &hide, &language, &snowPaid, &snowEnabled, &catPaid, &cat, &catPosition, &catMovable, &catX, &catY)
	if err != nil {
		return "", err
	}
	groupID := s.ID
	if group.Valid {
		groupID = group.String
	}
	var maxPage int
	if err := sqldb.QueryRow("SELECT COALESCE(MAX(page), 0) FROM sofreh WHERE group_id = ? OR id = ?", groupID, groupID).Scan(&maxPage); err != nil {
		return "", err
	}
	id := newID()
	lang := "fa"
	if language.Valid && language.String == "en" {
		lang = "en"
	}
	_, err = sqldb.Exec("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, kdf_salt, pub_key, wrapped_key, group_id, page, hide_names, language, snow_paid, snow_enabled, cat_paid, cat, cat_position, cat_movable, cat_x, cat_y, is_public) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT is_public FROM sofreh WHERE id=?))",
		id, ownerSalt, ownerHash, s.Name, s.Design, s.Image, nowMs(), nullStr(kdf), nullStr(pub), nullStr(wrapped), groupID, maxPage+1, hide, lang, snowPaid, snowEnabled, catPaid, cat, catPosition.String, catMovable, catX, catY, groupID)
	return id, err
}

// setHideNames: owner toggle, chain-wide so every page reads consistently.
func setHideNames(id string, hide bool) bool {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	v := 0
	if hide {
		v = 1
	}
	_, _ = sqldb.Exec("UPDATE sofreh SET hide_names = ? WHERE group_id = ? OR id = ?", v, groupID, groupID)
	return hide
}

// renameSofreh: owner rename, chain-wide so every page reads the new
// name. A soft-deleted sofreh cannot be renamed.
// setSofrehDesign changes the carpet design (or uploaded photo) of every
// page of the logical sofreh. image is nil for carpet designs.
func setSofrehDesign(id, design string, image *string) bool {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET design = ?, image = ? WHERE (group_id = ? OR id = ?) AND deleted_at IS NULL", design, image, groupID, groupID)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	if n > 0 {
		// Switching between a built-in design and a custom photo
		// changes public-page eligibility.
		bustPublicPageCache()
	}
	return n > 0
}

// sofrehIDByUsername resolves a shared @username link to the first page
// of the sofreh carrying that username, only while the owner keeps
// username sharing on (default on).
func sofrehIDByUsername(username string) string {
	id, _ := sharedSofrehMeta(username)
	return id
}

func sharedSofrehMeta(username string) (string, string) {
	var id, name string
	err := sqldbRead.QueryRow("SELECT id,name FROM sofreh WHERE username=? AND page=0 AND username_share=1 AND deleted_at IS NULL", username).Scan(&id, &name)
	if err != nil || hidden[id] {
		return "", ""
	}
	return id, name
}

func setUsernameShare(id string, on bool) bool {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	v := 0
	if on {
		v = 1
	}
	_, err := sqldb.Exec("UPDATE sofreh SET username_share = ? WHERE group_id = ? OR id = ?", v, groupID, groupID)
	return err == nil
}

// setSofrehLanguage: owner picks the language guests see the sofreh
// in ("fa" or "en"), chain-wide so every page reads consistently.
func setSofrehLanguage(id, language string) bool {
	if language != "fa" && language != "en" {
		return false
	}
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET language = ? WHERE (group_id = ? OR id = ?) AND deleted_at IS NULL", language, groupID, groupID)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n > 0
}

// Snow effect: a paid owner extra. snow_paid is set only by a
// verified Daramet order (kind 'snow'); the owner can then toggle
// snow_enabled chain-wide. Unpaid sofrehs never render snow.
func setSnowEnabled(id string, on bool) bool {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	v := 0
	if on {
		v = 1
	}
	res, err := sqldb.Exec("UPDATE sofreh SET snow_enabled = ? WHERE (group_id = ? OR id = ?) AND snow_paid = 1 AND deleted_at IS NULL", v, groupID, groupID)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n > 0
}

func grantSnow(id string) {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	_, _ = sqldb.Exec("UPDATE sofreh SET snow_paid = 1, snow_enabled = 1 WHERE group_id = ? OR id = ?", groupID, groupID)
}

func renameSofreh(id, name string) bool {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET name = ? WHERE (group_id = ? OR id = ?) AND deleted_at IS NULL", name, groupID, groupID)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n > 0
}

// deleteGraceMs: a deleted sofreh stays restorable for one day,
// then purgeExpiredDeleted erases it for good.
const deleteGraceMs = 24 * 60 * 60 * 1000

// deletedAtOf: when this sofreh was soft-deleted (0 = not deleted /
// unknown). Any page id of the group answers for the whole group.
func deletedAtOf(id string) int64 {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	var at sql.NullInt64
	_ = sqldbRead.QueryRow("SELECT MAX(deleted_at) FROM sofreh WHERE group_id = ? OR id = ?", groupID, groupID).Scan(&at)
	if at.Valid {
		return at.Int64
	}
	return 0
}

// softDeleteSofrehGroup hides the whole logical sofreh and ends its
// owner sessions; rows and files stay for the grace day so the owner
// can restore. Caller holds placementMu.
func softDeleteSofrehGroup(id string, now int64) bool {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET deleted_at = ? WHERE (group_id = ? OR id = ?) AND deleted_at IS NULL", now, groupID, groupID)
	if err != nil {
		return false
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return false
	}
	_, _ = sqldb.Exec("DELETE FROM session WHERE sofreh_id IN (SELECT id FROM sofreh WHERE group_id = ? OR id = ?)", groupID, groupID)
	return true
}

// restoreSofrehGroup brings a soft-deleted sofreh back, inside grace.
func restoreSofrehGroup(id string) bool {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET deleted_at = NULL WHERE group_id = ? OR id = ?", groupID, groupID)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n > 0
}

// purgeExpiredDeleted hard-deletes every sofreh whose grace day has
// passed, erasing its stored objects too. Returns how many logical
// sofrehs were purged.
func purgeExpiredDeleted(now int64) int {
	rows, err := sqldbRead.Query("SELECT id FROM sofreh WHERE deleted_at IS NOT NULL AND deleted_at <= ? AND page = 0", now-deleteGraceMs)
	if err != nil {
		return 0
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	purged := 0
	for _, id := range ids {
		placementMu.Lock()
		objects, ok := deleteSofrehGroup(id)
		placementMu.Unlock()
		if !ok {
			continue
		}
		eraseStoredObjects(objects)
		purged++
	}
	return purged
}

type storedObject struct {
	Key   string // S3 key, e.g. audio/<32hex>
	Local string // local disk path
}

// deleteSofrehGroup removes a whole logical sofreh: every page, its
// items and owner sessions, in one transaction. Support messages and
// child sofrehs keep existing, just unlinked. It returns the stored
// objects (photo, attachments, voice notes) that no remaining row
// references, so the caller can erase them from disk and S3 after the
// commit. Caller holds placementMu so no guest placement can race it.
func deleteSofrehGroup(id string) ([]storedObject, bool) {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	rows, err := sqldb.Query("SELECT id, image FROM sofreh WHERE group_id = ? OR id = ?", groupID, groupID)
	if err != nil {
		return nil, false
	}
	var pageIDs []string
	images := map[string]bool{}
	for rows.Next() {
		var pid string
		var image sql.NullString
		if err := rows.Scan(&pid, &image); err != nil {
			rows.Close()
			return nil, false
		}
		pageIDs = append(pageIDs, pid)
		if image.Valid && imageNameRe.MatchString(image.String) {
			images[image.String] = true
		}
	}
	rows.Close()
	if len(pageIDs) == 0 {
		return nil, false
	}
	marks := strings.TrimSuffix(strings.Repeat("?,", len(pageIDs)), ",")
	args := make([]any, len(pageIDs))
	for i, pid := range pageIDs {
		args[i] = pid
	}
	files := map[string]bool{}
	audios := map[string]bool{}
	videos := map[string]bool{}
	rows, err = sqldb.Query("SELECT file_stored, video_stored, audio_stored FROM item WHERE sofreh_id IN ("+marks+")", args...)
	if err != nil {
		return nil, false
	}
	for rows.Next() {
		var file, video, audio sql.NullString
		if err := rows.Scan(&file, &video, &audio); err != nil {
			rows.Close()
			return nil, false
		}
		if file.Valid && fileStoredRe.MatchString(file.String) {
			files[file.String] = true
		}
		if audio.Valid && fileStoredRe.MatchString(audio.String) {
			audios[audio.String] = true
		}
		if video.Valid && fileStoredRe.MatchString(video.String) {
			videos[video.String] = true
		}
	}
	rows.Close()

	tx, err := sqldb.Begin()
	if err != nil {
		return nil, false
	}
	defer tx.Rollback()
	for _, q := range []string{
		"UPDATE contact SET sofreh_id = NULL WHERE sofreh_id IN (" + marks + ")",
		"UPDATE sofreh SET referrer_id = NULL WHERE referrer_id IN (" + marks + ")",
		"DELETE FROM session WHERE sofreh_id IN (" + marks + ")",
		"DELETE FROM item WHERE sofreh_id IN (" + marks + ")",
		"DELETE FROM sofreh WHERE id IN (" + marks + ")",
	} {
		if _, err := tx.Exec(q, args...); err != nil {
			return nil, false
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, false
	}

	// Only erase objects nothing else references any more.
	var objects []storedObject
	for name := range images {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM sofreh WHERE image = ?", name).Scan(&n) == nil && n == 0 {
			objects = append(objects, storedObject{"uploads/" + name, filepath.Join(uploadDir(), name)})
		}
	}
	for name := range files {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE file_stored = ?", name).Scan(&n) == nil && n == 0 {
			objects = append(objects, storedObject{"files/" + name, filepath.Join(fileDir(), name)})
		}
	}
	for name := range audios {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE audio_stored = ?", name).Scan(&n) == nil && n == 0 {
			objects = append(objects, storedObject{"audio/" + name, filepath.Join(audioDir(), name)})
		}
	}
	for name := range videos {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE video_stored = ?", name).Scan(&n) == nil && n == 0 {
			objects = append(objects, storedObject{"video/" + name, filepath.Join(videoDir(), name)})
		}
	}
	return objects, true
}

// secret is the raw password for legacy sofrehs, authKey for E2E ones
func checkPassword(ctx context.Context, id, password string) (bool, error) {
	if hidden[id] {
		return false, nil
	}
	var saltHex, hashHex string
	err := sqldbRead.QueryRow("SELECT owner_salt, owner_hash FROM sofreh WHERE id = ?", id).Scan(&saltHex, &hashHex)
	// unknown sofreh still pays for a scrypt so timing does not reveal which ids exist
	if err != nil {
		saltHex = strings.Repeat("00", 16)
	}
	got, err := scryptHashCtx(ctx, password, saltHex)
	if err != nil {
		return false, err
	}
	want, err := hex.DecodeString(hashHex)
	if err != nil || len(want) == 0 {
		return false, nil
	}
	return subtle.ConstantTimeCompare(got, want) == 1, nil
}

// ── Sessions ───────────────────────────────────────────────────────

func newSession(sofrehID string) string {
	token := newToken()
	_, _ = sqldb.Exec("DELETE FROM session WHERE expires_at < ?", nowMs())
	// rotate: a fresh login invalidates every earlier session for this sofreh
	_, _ = sqldb.Exec("DELETE FROM session WHERE sofreh_id = ?", sofrehID)
	_, _ = sqldb.Exec("INSERT INTO session (token_hash, sofreh_id, expires_at) VALUES (?, ?, ?)", hashToken(token), sofrehID, nowMs()+sessionMs)
	return token
}

func hasSession(sofrehID, token string) bool {
	if token == "" || len(token) > 100 || hidden[sofrehID] {
		return false
	}
	var one int
	err := sqldbRead.QueryRow("SELECT 1 FROM session WHERE token_hash = ? AND sofreh_id = ? AND expires_at > ?", hashToken(token), sofrehID, nowMs()).Scan(&one)
	return err == nil
}

// hasGroupSession: owner session for any page of the same logical
// sofreh. The session is minted for the page the owner logged in on,
// but rename/hide-names act on the whole chain and the owner link may
// point at a different page (e.g. a continuation page), so an exact
// page match wrongly rejects the real owner.
func hasGroupSession(sofrehID, token string) bool {
	if hasSession(sofrehID, token) {
		return true
	}
	sid := sessionSofreh(token)
	if sid == nil {
		return false
	}
	g1, g2 := groupIDOf(sofrehID), groupIDOf(*sid)
	if g1 == "" {
		g1 = sofrehID
	}
	if g2 == "" {
		g2 = *sid
	}
	return g1 == g2
}

// sessionSofreh resolves a valid owner session cookie to its sofreh, so
// a support message sent while logged in as owner can link to it.
func sessionSofreh(token string) *string {
	if token == "" || len(token) > 100 {
		return nil
	}
	var id string
	err := sqldbRead.QueryRow("SELECT sofreh_id FROM session WHERE token_hash = ? AND expires_at > ?", hashToken(token), nowMs()).Scan(&id)
	if err != nil || hidden[id] {
		return nil
	}
	return &id
}

func endSession(token string) {
	if token != "" {
		_, _ = sqldb.Exec("DELETE FROM session WHERE token_hash = ?", hashToken(token))
	}
}

func newAdminSession() string { return newAdminSessionFor("") }
func newAdminSessionFor(username string) string {
	token := newToken()
	_, _ = sqldb.Exec("DELETE FROM admin_session WHERE expires_at < ?", nowMs())
	// rotate only this admin's earlier sessions; other admins stay signed in
	if username != "" {
		_, _ = sqldb.Exec("DELETE FROM admin_session WHERE username = ?", username)
	} else {
		_, _ = sqldb.Exec("DELETE FROM admin_session WHERE username IS NULL OR username = ''")
	}
	var u any
	if username != "" {
		u = username
	}
	_, _ = sqldb.Exec("INSERT INTO admin_session (token_hash, expires_at, username) VALUES (?, ?, ?)", hashToken(token), nowMs()+adminSessionMs, u)
	return token
}

func hasAdminSession(token string) bool {
	if token == "" || len(token) > 100 {
		return false
	}
	var one int
	err := sqldbRead.QueryRow("SELECT 1 FROM admin_session WHERE token_hash = ? AND expires_at > ?", hashToken(token), nowMs()).Scan(&one)
	return err == nil
}

func endAdminSession(token string) {
	if token != "" {
		_, _ = sqldb.Exec("DELETE FROM admin_session WHERE token_hash = ?", hashToken(token))
	}
}

// ── Items ──────────────────────────────────────────────────────────

// placementMu serializes the place/move atomic sections (duplicate
// re-check + page pick + spot + insert; move read + spot + update) that
// Node gets from synchronous execution. Handlers hold it across those
// steps only — never across body reads or scrypt.
var placementMu sync.Mutex

type PublicItem struct {
	ID       string  `json:"id"`
	Kind     string  `json:"kind"`
	X        float64 `json:"x"`
	Y        float64 `json:"y"`
	Guest    string  `json:"guest"`
	FileName *string `json:"fileName,omitempty"`
	FileSize *int64  `json:"fileSize,omitempty"`
	// Admin items get a gold halo on the board; boolean only, no identity.
	Admin bool `json:"admin,omitempty"`
}

type OwnerItem struct {
	PublicItem
	Message  string `json:"message,omitempty"`
	Enc      any    `json:"enc,omitempty"`
	AudioEnc any    `json:"audioEnc,omitempty"`
	FalID    *int64 `json:"falId,omitempty"`
	Reported int    `json:"reported"`
}

// publicItems: guest-facing items of one page, reported excluded. When the
// owner hid names, guest names are blanked in the query itself so they
// never reach the payload; owner/admin reads keep the real names.
func publicItems(sofrehID string, hideNames bool) []PublicItem {
	return publicItemsOn(sqldbRead, sofrehID, hideNames)
}

func publicItemsOn(db *sql.DB, sofrehID string, hideNames bool) []PublicItem {
	guest := "guest"
	if hideNames {
		guest = "''"
	}
	rows, err := db.Query("SELECT id, kind, x, y, "+guest+" AS guest, admin_item FROM item WHERE sofreh_id = ? AND reported = 0 ORDER BY created_at", sofrehID)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := []PublicItem{}
	for rows.Next() {
		var it PublicItem
		var admin int
		if err := rows.Scan(&it.ID, &it.Kind, &it.X, &it.Y, &it.Guest, &admin); err != nil {
			continue
		}
		it.Admin = admin != 0
		out = append(out, it)
	}
	return out
}

type ownerItemRaw struct {
	PublicItem
	Message       string
	MessageAppend string
	Enc           *string
	EncAppend     *string
	AudioEnc      *string
	VideoEnc      *string
	FileEnc       *string
	FalID         *int64
	Reported      int
}

// ownerItemsRawChain returns items by page (reported included, real names),
// with the raw enc/audio_enc JSON strings for the handler to safe-parse
// (and to withhold entirely while locked).
func ownerItemsRawChain(pages []Sofreh) map[string][]ownerItemRaw {
	if len(pages) == 0 {
		return nil
	}
	ids := make([]any, len(pages))
	for i, page := range pages {
		ids[i] = page.ID
	}
	params := strings.Repeat(",?", len(ids)-1)
	rows, err := sqldbRead.Query("SELECT sofreh_id, id, kind, x, y, guest, message, enc, fal_id, reported, file_name, file_size, video_enc, audio_enc, admin_item, file_enc, enc_append, message_append FROM item WHERE sofreh_id IN (?"+params+") ORDER BY sofreh_id, created_at", ids...)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := make(map[string][]ownerItemRaw, len(pages))
	for rows.Next() {
		var pageID string
		var it ownerItemRaw
		var enc, fn, videoEnc, audioEnc, fileEnc, encAppend, msgAppend sql.NullString
		var fal, fs sql.NullInt64
		var admin int
		if err := rows.Scan(&pageID, &it.ID, &it.Kind, &it.X, &it.Y, &it.Guest, &it.Message, &enc, &fal, &it.Reported, &fn, &fs, &videoEnc, &audioEnc, &admin, &fileEnc, &encAppend, &msgAppend); err != nil {
			continue
		}
		it.Enc = nullStr(enc)
		it.EncAppend = nullStr(encAppend)
		it.MessageAppend = msgAppend.String
		it.AudioEnc = nullStr(audioEnc)
		it.VideoEnc = nullStr(videoEnc)
		it.FileEnc = nullStr(fileEnc)
		it.FalID = nullInt(fal)
		it.FileName = nullStr(fn)
		it.FileSize = nullInt(fs)
		it.Admin = admin != 0
		out[pageID] = append(out[pageID], it)
	}
	return out
}

type itemFile struct {
	SofrehID   string
	FileName   *string
	FileStored *string
	FileSize   *int64
	FileEnc    *string
	Reported   int
}

// getItemFile: metadata for the owner-only download route; never expose
// file_stored to the client.
func getItemFile(id string) *itemFile {
	var f itemFile
	var fn, fs, fe sql.NullString
	var size sql.NullInt64
	err := sqldbRead.QueryRow("SELECT sofreh_id, file_name, file_stored, file_size, reported, file_enc FROM item WHERE id = ?", id).
		Scan(&f.SofrehID, &fn, &fs, &size, &f.Reported, &fe)
	if err != nil {
		return nil
	}
	f.FileName = nullStr(fn)
	f.FileStored = nullStr(fs)
	f.FileSize = nullInt(size)
	f.FileEnc = nullStr(fe)
	return &f
}

type itemMedia struct {
	SofrehID string
	Stored   *string
	Enc      *string
	Reported int
}

// getItemMedia: metadata for the owner-only sealed media download route;
// never expose audio_stored to the client.
func getItemMedia(id string, video bool) *itemMedia {
	var a itemMedia
	var stored, enc sql.NullString
	query := "SELECT sofreh_id, audio_stored, audio_enc, reported FROM item WHERE id = ?"
	if video {
		query = "SELECT sofreh_id, video_stored, video_enc, reported FROM item WHERE id = ?"
	}
	err := sqldbRead.QueryRow(query, id).
		Scan(&a.SofrehID, &stored, &enc, &a.Reported)
	if err != nil {
		return nil
	}
	a.Stored = nullStr(stored)
	a.Enc = nullStr(enc)
	return &a
}

type moveItemRow struct {
	SofrehID      string
	GuestHash     *string
	CreatedAt     int64
	MoveStartedAt *int64
}

// getItemForMove: the fields the move route gates on (existence, owner
// guest_hash, placement time, and when the guest pressed move). Reported
// items can still be moved, so reported is not selected.
func getItemForMove(id string) *moveItemRow {
	var m moveItemRow
	var gh sql.NullString
	var started sql.NullInt64
	err := sqldb.QueryRow("SELECT sofreh_id, guest_hash, created_at, move_started_at FROM item WHERE id = ?", id).
		Scan(&m.SofrehID, &gh, &m.CreatedAt, &started)
	if err != nil {
		return nil
	}
	m.GuestHash = nullStr(gh)
	if started.Valid {
		m.MoveStartedAt = &started.Int64
	}
	return &m
}

// startMoveWindow stamps the first press of «جابه‌جاش کن»; later presses
// keep the original stamp, so the 60s window never extends. Caller holds
// placementMu.
func startMoveWindow(id string, at int64) error {
	_, err := sqldb.Exec("UPDATE item SET move_started_at = ? WHERE id = ? AND move_started_at IS NULL", at, id)
	return err
}

// moveItem updates position only; the move window runs from the first
// press of the move button and never extends.
func moveItem(id string, x, y float64) error {
	_, err := sqldb.Exec("UPDATE item SET x = ?, y = ? WHERE id = ?", x, y, id)
	return err
}

// deleteOwnItem removes one item only when the caller's guest hash
// owns it. It returns the item's page id and the stored objects
// (attachment, voice note) nothing else references, for the caller to
// erase after the row is gone. found=false means no such item;
// owned=false means it belongs to another guest. Caller holds
// placementMu so placement cannot race the delete.
func itemSofrehID(id string) (string, bool) {
	var sofrehID string
	if err := sqldb.QueryRow("SELECT sofreh_id FROM item WHERE id = ?", id).Scan(&sofrehID); err != nil {
		return "", false
	}
	return sofrehID, true
}

func deleteOwnItem(id, guestHash string) (sofrehID string, objects []storedObject, found, owned bool) {
	var gh, file, video, audio sql.NullString
	err := sqldb.QueryRow("SELECT sofreh_id, guest_hash, file_stored, video_stored, audio_stored FROM item WHERE id = ?", id).
		Scan(&sofrehID, &gh, &file, &video, &audio)
	if err != nil {
		return "", nil, false, false
	}
	if !gh.Valid || gh.String != guestHash {
		return sofrehID, nil, true, false
	}
	res, err := sqldb.Exec("DELETE FROM item WHERE id = ? AND guest_hash = ?", id, guestHash)
	if err != nil {
		return sofrehID, nil, true, false
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sofrehID, nil, true, false
	}
	return sofrehID, unreferencedItemObjects(file, video, audio), true, true
}

// deleteItemAsOwner removes any item on the owner's sofreh (the caller
// has already checked the owner session against the item's sofreh
// group). Same erasure reporting as deleteOwnItem. Caller holds
// placementMu.
func deleteItemAsOwner(id string) (sofrehID string, objects []storedObject, found bool) {
	var file, video, audio sql.NullString
	err := sqldb.QueryRow("SELECT sofreh_id, file_stored, video_stored, audio_stored FROM item WHERE id = ?", id).
		Scan(&sofrehID, &file, &video, &audio)
	if err != nil {
		return "", nil, false
	}
	res, err := sqldb.Exec("DELETE FROM item WHERE id = ?", id)
	if err != nil {
		return sofrehID, nil, false
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sofrehID, nil, false
	}
	return sofrehID, unreferencedItemObjects(file, video, audio), true
}

func unreferencedItemObjects(file, video, audio sql.NullString) (objects []storedObject) {
	if file.Valid && fileStoredRe.MatchString(file.String) {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE file_stored = ?", file.String).Scan(&n) == nil && n == 0 {
			objects = append(objects, storedObject{"files/" + file.String, filepath.Join(fileDir(), file.String)})
		}
	}
	if audio.Valid && fileStoredRe.MatchString(audio.String) {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE audio_stored = ?", audio.String).Scan(&n) == nil && n == 0 {
			objects = append(objects, storedObject{"audio/" + audio.String, filepath.Join(audioDir(), audio.String)})
		}
	}
	if video.Valid && fileStoredRe.MatchString(video.String) {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE video_stored = ?", video.String).Scan(&n) == nil && n == 0 {
			objects = append(objects, storedObject{"video/" + video.String, filepath.Join(videoDir(), video.String)})
		}
	}
	return objects
}

// editOwnLetter replaces the guest name and sealed letter of the
// caller's own item only. enc set => message stored empty, exactly
// like placement; legacy plaintext sofrehs keep plaintext message.
// Caller holds placementMu.
func editOwnLetter(id, guestHash, guest, message string, enc *string) (sofrehID string, found, owned bool) {
	var gh sql.NullString
	err := sqldb.QueryRow("SELECT sofreh_id, guest_hash FROM item WHERE id = ?", id).Scan(&sofrehID, &gh)
	if err != nil {
		return "", false, false
	}
	if !gh.Valid || gh.String != guestHash {
		return sofrehID, true, false
	}
	res, err := sqldb.Exec("UPDATE item SET guest = ?, message = ?, enc = ? WHERE id = ? AND guest_hash = ?", guest, message, enc, id, guestHash)
	if err != nil {
		return sofrehID, true, false
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sofrehID, true, false
	}
	return sofrehID, true, true
}

// editOwnItemInput is one guest edit: letter replace/append/keep plus
// voice-note and picture keep/delete/replace. New media bytes are
// already stored by the handler under random names; this only swaps
// the row pointers and reports the old objects for erasure.
type editOwnItemInput struct {
	Guest       string
	LetterMode  string // "replace" | "append" | "keep"
	Message     string
	Enc         *string
	AudioAction string // "keep" | "delete" | "replace"
	AudioStored *string
	AudioEnc    *string
	VideoAction string // "keep" | "delete" | "replace"
	VideoStored *string
	VideoEnc    *string
	FileAction  string // "keep" | "delete" | "replace"
	FileStored  *string
	FileSize    *int64
	FileEnc     *string
}

func editOwnItem(id, guestHash string, in editOwnItemInput) (sofrehID string, old []storedObject, hasVideo, hasAudio, hasFile, found, owned bool) {
	var gh, file, video, audio, encAppend, msgAppend sql.NullString
	err := sqldb.QueryRow("SELECT sofreh_id, guest_hash, file_stored, video_stored, audio_stored, enc_append, message_append FROM item WHERE id = ?", id).
		Scan(&sofrehID, &gh, &file, &video, &audio, &encAppend, &msgAppend)
	if err != nil {
		return "", nil, false, false, false, false, false
	}
	if !gh.Valid || gh.String != guestHash {
		return sofrehID, nil, false, false, false, true, false
	}
	sets := []string{"guest = ?"}
	args := []any{in.Guest}
	switch in.LetterMode {
	case "replace":
		sets = append(sets, "message = ?", "enc = ?")
		args = append(args, in.Message, in.Enc)
	case "append":
		if in.Enc != nil {
			// Appended chunks stay sealed one by one; the owner joins
			// them after the main letter. Capped so appends cannot
			// grow the row without bound.
			var chunks []json.RawMessage
			if encAppend.Valid && encAppend.String != "" {
				_ = json.Unmarshal([]byte(encAppend.String), &chunks)
			}
			if len(chunks) >= 20 {
				return sofrehID, nil, false, false, false, true, false
			}
			chunks = append(chunks, json.RawMessage(*in.Enc))
			joined, _ := json.Marshal(chunks)
			sets = append(sets, "enc_append = ?")
			args = append(args, string(joined))
		} else {
			joined := in.Message
			if msgAppend.Valid && msgAppend.String != "" {
				joined = msgAppend.String + "\n\n" + in.Message
			}
			if len([]rune(joined)) > 20000 {
				return sofrehID, nil, false, false, false, true, false
			}
			sets = append(sets, "message_append = ?")
			args = append(args, joined)
		}
	}
	hasAudio = audio.Valid
	switch in.AudioAction {
	case "delete":
		sets = append(sets, "audio_stored = NULL", "audio_enc = NULL")
		hasAudio = false
	case "replace":
		sets = append(sets, "audio_stored = ?", "audio_enc = ?")
		args = append(args, in.AudioStored, in.AudioEnc)
		hasAudio = true
	}
	hasVideo = video.Valid
	switch in.VideoAction {
	case "delete":
		sets = append(sets, "video_stored = NULL", "video_enc = NULL")
		hasVideo = false
	case "replace":
		sets = append(sets, "video_stored = ?", "video_enc = ?")
		args = append(args, in.VideoStored, in.VideoEnc)
		hasVideo = true
	}
	hasFile = file.Valid
	switch in.FileAction {
	case "delete":
		sets = append(sets, "file_stored = NULL", "file_enc = NULL", "file_name = NULL", "file_size = NULL", "file_type = NULL")
		hasFile = false
	case "replace":
		sets = append(sets, "file_stored = ?", "file_enc = ?", "file_name = NULL", "file_size = ?", "file_type = NULL")
		args = append(args, in.FileStored, in.FileEnc, in.FileSize)
		hasFile = true
	}
	args = append(args, id, guestHash)
	res, err := sqldb.Exec("UPDATE item SET "+strings.Join(sets, ", ")+" WHERE id = ? AND guest_hash = ?", args...)
	if err != nil {
		return sofrehID, nil, false, false, false, true, false
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sofrehID, nil, false, false, false, true, false
	}
	// Old media nothing else references is erased by the caller.
	if in.FileAction != "keep" && file.Valid && fileStoredRe.MatchString(file.String) {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE file_stored = ?", file.String).Scan(&n) == nil && n == 0 {
			old = append(old, storedObject{"files/" + file.String, filepath.Join(fileDir(), file.String)})
		}
	}
	if in.AudioAction != "keep" && audio.Valid && fileStoredRe.MatchString(audio.String) {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE audio_stored = ?", audio.String).Scan(&n) == nil && n == 0 {
			old = append(old, storedObject{"audio/" + audio.String, filepath.Join(audioDir(), audio.String)})
		}
	}
	if (in.VideoAction == "replace" || in.VideoAction == "delete") && video.Valid && fileStoredRe.MatchString(video.String) {
		var n int
		if sqldb.QueryRow("SELECT count(*) FROM item WHERE video_stored = ?", video.String).Scan(&n) == nil && n == 0 {
			old = append(old, storedObject{"video/" + video.String, filepath.Join(videoDir(), video.String)})
		}
	}
	return sofrehID, old, hasVideo, hasAudio, hasFile, true, true
}

func countItems(sofrehID string) int {
	var n int
	if err := sqldb.QueryRow("SELECT COUNT(*) FROM item WHERE sofreh_id = ?", sofrehID).Scan(&n); err != nil {
		return 0
	}
	return n
}

// countChainItems: gifts across every page of the logical sofreh,
// reported excluded (the total the guest page shows).
func countChainItems(id string) int {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	var n int
	err := sqldbRead.QueryRow("SELECT COUNT(*) FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE i.reported = 0 AND (s.group_id = ? OR s.id = ?)", groupID, groupID).Scan(&n)
	if err != nil {
		return 0
	}
	return n
}

type addItemInput struct {
	SofrehID    string
	Kind        string
	X, Y        float64
	Guest       string
	Message     string
	Enc         *string
	FalID       *int64
	GuestHash   string
	FileName    *string
	FileStored  *string
	FileSize    *int64
	FileType    *string
	AudioStored *string
	AudioEnc    *string
	VideoStored *string
	VideoEnc    *string
	FileEnc     *string
	Admin       bool
}

// addItem: enc set => message is ” and only the sealed ciphertext is
// stored; file/audio bytes live on disk under their random-hex names.
func addItem(i addItemInput) (string, error) {
	id := newID()
	adminItem := 0
	if i.Admin {
		adminItem = 1
	}
	_, err := sqldb.Exec("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, enc, fal_id, guest_hash, file_name, file_stored, file_size, file_type, audio_stored, audio_enc, video_stored, video_enc, admin_item, created_at, file_enc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		id, i.SofrehID, i.Kind, i.X, i.Y, i.Guest, i.Message, i.Enc, i.FalID, i.GuestHash,
		i.FileName, i.FileStored, i.FileSize, i.FileType, i.AudioStored, i.AudioEnc, i.VideoStored, i.VideoEnc, adminItem, nowMs(), i.FileEnc)
	return id, err
}

// guestItemInChain: this guest already placed on ANY page of the group
// (reported included). Admin placements do not count: they never block
// a later regular placement from the same browser.
func guestItemInChain(groupID, guestHash string) bool {
	return guestItemInChainOn(sqldbRead, groupID, guestHash)
}

func guestItemInChainOn(db *sql.DB, groupID, guestHash string) bool {
	var id string
	err := db.QueryRow("SELECT i.id FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE (s.group_id = ? OR s.id = ?) AND i.guest_hash = ? AND i.admin_item = 0 LIMIT 1", groupID, groupID, guestHash).Scan(&id)
	return err == nil
}

// ── Contact / support replies ──────────────────────────────────────

type ContactMessage struct {
	Preview      *string         `json:"preview,omitempty"`
	ID           string          `json:"id"`
	Contact      string          `json:"contact"`
	Telegram     *string         `json:"telegram"`
	Message      string          `json:"message"`
	Read         int             `json:"read"`
	CreatedAt    int64           `json:"created_at"`
	Reply        *string         `json:"reply"`
	ReplyAt      *int64          `json:"reply_at"`
	CanReply     int             `json:"can_reply"`
	SenderID     *string         `json:"sender_id"`
	Username     *string         `json:"username"`
	Sofrehs      []LinkedSofreh  `json:"sofrehs"`
	Thread       []TicketMessage `json:"thread"`
	Closed       bool            `json:"closed"`
	Blocked      bool            `json:"blocked"`
	OrderRelated bool            `json:"order_related"`
	senderHash   string
	linkedID     *string
}

// LinkedSofreh is a sofreh tied to a support sender: created from the
// same browser (creator_hash matches the contact cookie hash) or owned
// by the session active when the message was sent.
type LinkedSofreh struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	Username  *string `json:"username"`
	CreatedAt int64   `json:"created_at"`
}

// orderRelatedExpr flags product-order tickets: a payment claim from the
// same browser, or order/payment wording in the ticket thread.
const orderRelatedExpr = `(EXISTS (SELECT 1 FROM payment_claim pc WHERE pc.sender_hash <> '' AND pc.sender_hash = contact.sender_hash)
 OR instr(contact.message, 'پرداخت') OR instr(contact.message, 'خرید') OR instr(contact.message, 'سفارش')
 OR instr(contact.message, 'دونیت') OR instr(contact.message, 'دارمت') OR instr(lower(contact.message), 'daramet')
 OR instr(contact.message, 'چیدنی خاص') OR instr(contact.message, 'آیتم پولی') OR instr(contact.message, 'لبو داغ')
 OR instr(contact.message, 'انار طلایی') OR instr(contact.message, 'قندون') OR instr(contact.message, 'گل و گلدون')
 OR instr(contact.message, 'چای کمرباریک') OR instr(contact.message, 'ظرف آجیل') OR instr(contact.message, 'لینک هدیه')
 OR instr(contact.message, 'گیفت') OR instr(lower(contact.message), 'yl-')
 OR EXISTS (SELECT 1 FROM contact_message om WHERE om.contact_id = contact.id AND (
   instr(om.message, 'پرداخت') OR instr(om.message, 'خرید') OR instr(om.message, 'سفارش')
   OR instr(om.message, 'دونیت') OR instr(om.message, 'دارمت') OR instr(lower(om.message), 'daramet')
   OR instr(om.message, 'چیدنی خاص') OR instr(om.message, 'آیتم پولی') OR instr(om.message, 'لبو داغ')
   OR instr(om.message, 'انار طلایی') OR instr(om.message, 'قندون') OR instr(om.message, 'گل و گلدون')
   OR instr(om.message, 'چای کمرباریک') OR instr(om.message, 'ظرف آجیل') OR instr(om.message, 'لینک هدیه')
   OR instr(om.message, 'گیفت') OR instr(lower(om.message), 'yl-'))))`

const contactCols = "id, contact, telegram, message, read, created_at, reply, reply_at, sender_hash IS NOT NULL AS can_reply, substr(sender_hash, 1, 8) AS sender_id, sender_hash, sofreh_id, closed_at IS NOT NULL AS closed, EXISTS (SELECT 1 FROM contact_block b WHERE (b.sender_hash IS NOT NULL AND b.sender_hash = contact.sender_hash) OR (b.username IS NOT NULL AND b.username IN (SELECT username FROM sofreh WHERE page = 0 AND username IS NOT NULL AND (creator_hash = contact.sender_hash OR id = contact.sofreh_id)))) AS blocked, " + orderRelatedExpr + " AS order_related"

func scanContact(scan func(...any) error) (ContactMessage, error) {
	var c ContactMessage
	var tg, reply, senderID, senderHash, linkedID sql.NullString
	var replyAt sql.NullInt64
	var closed, blocked, orderRelated int
	err := scan(&c.ID, &c.Contact, &tg, &c.Message, &c.Read, &c.CreatedAt, &reply, &replyAt, &c.CanReply, &senderID, &senderHash, &linkedID, &closed, &blocked, &orderRelated)
	c.Closed = closed != 0
	c.Blocked = blocked != 0
	c.OrderRelated = orderRelated != 0
	c.senderHash = senderHash.String
	c.linkedID = nullStr(linkedID)
	c.Sofrehs = []LinkedSofreh{}
	c.Telegram = nullStr(tg)
	// Short stable sender tag for the admin list: first 8 chars of the
	// hash only, never the full hash. Missing hash stays null.
	if senderID.Valid && senderID.String != "" {
		tag := "#" + senderID.String
		c.SenderID = &tag
	}
	c.Reply = nullStr(reply)
	c.ReplyAt = nullInt(replyAt)
	return c, err
}

// addContact: only the sender cookie hash is stored, never the token.
func addContact(contact string, telegram *string, message, senderHash string, sofrehID *string) string {
	id := newID()
	now := nowMs()
	_, _ = sqldb.Exec("INSERT INTO contact (id, contact, telegram, message, created_at, sender_hash, sofreh_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
		id, contact, telegram, message, now, senderHash, sofrehID)
	_, _ = sqldb.Exec("INSERT INTO contact_message (id, contact_id, sender, message, created_at) VALUES (?, ?, 'user', ?, ?)",
		newID(), id, message, now)
	return id
}

// TicketMessage is one chat bubble inside a support ticket.
type TicketMessage struct {
	ID        string `json:"id"`
	Sender    string `json:"sender"`
	Message   string `json:"message"`
	CreatedAt int64  `json:"created_at"`
}

// threadFor returns a ticket's chat messages, oldest first. Tickets from
// before threads existed were backfilled at startup, so this is the whole
// conversation.
func threadFor(contactID string) []TicketMessage {
	rows, err := sqldbRead.Query("SELECT id, sender, message, created_at FROM contact_message WHERE contact_id = ? ORDER BY created_at, rowid LIMIT 500", contactID)
	if err != nil {
		return []TicketMessage{}
	}
	defer rows.Close()
	out := []TicketMessage{}
	for rows.Next() {
		var m TicketMessage
		if rows.Scan(&m.ID, &m.Sender, &m.Message, &m.CreatedAt) == nil {
			out = append(out, m)
		}
	}
	return out
}

const (
	ticketMsgOK = iota
	ticketMsgNotFound
	ticketMsgClosed
)

// addTicketMessage appends a user follow-up to their own ticket only
// (sender_hash must match) and marks the ticket unread for admin.
// Closed tickets reject follow-ups until an admin reopens them.
func addTicketMessage(contactID, senderHash, message string) int {
	var owner sql.NullString
	var closedAt sql.NullInt64
	if err := sqldbRead.QueryRow("SELECT sender_hash, closed_at FROM contact WHERE id = ?", contactID).Scan(&owner, &closedAt); err != nil {
		return ticketMsgNotFound
	}
	if !owner.Valid || owner.String != senderHash {
		return ticketMsgNotFound
	}
	if closedAt.Valid {
		return ticketMsgClosed
	}
	now := nowMs()
	if _, err := sqldb.Exec("INSERT INTO contact_message (id, contact_id, sender, message, created_at) VALUES (?, ?, 'user', ?, ?)",
		newID(), contactID, message, now); err != nil {
		return ticketMsgNotFound
	}
	_, _ = sqldb.Exec("UPDATE contact SET read = 0, archived_at = NULL WHERE id = ?", contactID)
	return ticketMsgOK
}

// setTicketClosed closes or reopens one ticket conversation.
func setTicketClosed(id string, closed bool) bool {
	var res sql.Result
	var err error
	if closed {
		res, err = sqldb.Exec("UPDATE contact SET closed_at = ?, read = 1 WHERE id = ?", nowMs(), id)
	} else {
		res, err = sqldb.Exec("UPDATE contact SET closed_at = NULL WHERE id = ?", id)
	}
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n > 0
}

// linkedUsername resolves the username tied to a ticket sender: a sofreh
// created from the same browser, or the sofreh whose owner session was
// active when the ticket was sent.
func linkedUsername(senderHash string, sofrehID *string) *string {
	var username sql.NullString
	err := sqldbRead.QueryRow(
		"SELECT username FROM sofreh WHERE page = 0 AND username IS NOT NULL AND (creator_hash = ? OR id = ?) ORDER BY created_at DESC LIMIT 1",
		senderHash, sofrehID).Scan(&username)
	if err != nil || !username.Valid {
		return nil
	}
	return &username.String
}

// setSenderBlocked blocks or unblocks a ticket's sender from opening new
// tickets, by sender hash and by linked username when there is one.
func setSenderBlocked(id string, blocked bool) bool {
	var senderHash sql.NullString
	var sofrehID sql.NullString
	if err := sqldbRead.QueryRow("SELECT sender_hash, sofreh_id FROM contact WHERE id = ?", id).Scan(&senderHash, &sofrehID); err != nil {
		return false
	}
	username := linkedUsername(senderHash.String, nullStr(sofrehID))
	if !senderHash.Valid && username == nil {
		return false
	}
	if blocked {
		_, _ = sqldb.Exec("DELETE FROM contact_block WHERE (sender_hash IS NOT NULL AND sender_hash = ?) OR (username IS NOT NULL AND username = ?)", senderHash, username)
		_, err := sqldb.Exec("INSERT INTO contact_block (sender_hash, username, created_at) VALUES (?, ?, ?)", senderHash, username, nowMs())
		return err == nil
	}
	_, err := sqldb.Exec("DELETE FROM contact_block WHERE (sender_hash IS NOT NULL AND sender_hash = ?) OR (username IS NOT NULL AND username = ?)", senderHash, username)
	return err == nil
}

// ticketSenderBlocked reports whether this browser (or its linked
// username) is blocked from opening new tickets.
func ticketSenderBlocked(senderHash string, sofrehID *string) bool {
	var n int
	err := sqldbRead.QueryRow(`SELECT COUNT(*) FROM contact_block b
		WHERE (b.sender_hash IS NOT NULL AND b.sender_hash = ?)
		   OR (b.username IS NOT NULL AND b.username IN (
			SELECT username FROM sofreh WHERE page = 0 AND username IS NOT NULL AND (creator_hash = ? OR id = ?)))`,
		senderHash, senderHash, sofrehID).Scan(&n)
	return err == nil && n > 0
}

// linkContactSofrehs fills each message's sofrehs from the same-browser
// creator hash or the owner session captured at send time. Admin only;
// the full hash never leaves the server.
func linkContactSofrehs(list []ContactMessage) {
	for i := range list {
		c := &list[i]
		if c.senderHash == "" && c.linkedID == nil {
			continue
		}
		rows, err := sqldbRead.Query(
			"SELECT id, name, username, created_at FROM sofreh WHERE page = 0 AND (creator_hash = ? OR id = ?) ORDER BY created_at DESC LIMIT 5",
			c.senderHash, c.linkedID)
		if err != nil {
			continue
		}
		for rows.Next() {
			var s LinkedSofreh
			var username sql.NullString
			if rows.Scan(&s.ID, &s.Name, &username, &s.CreatedAt) == nil && !hidden[s.ID] {
				s.Username = nullStr(username)
				c.Sofrehs = append(c.Sofrehs, s)
				if c.Username == nil && s.Username != nil {
					c.Username = s.Username
				}
			}
		}
		rows.Close()
	}
}

// listContacts / moreContacts: newest first. limit/offset are float64 so
// the admin pagination params pass through untruncated like Node (spec
// §13) — a fractional value makes SQLite raise "datatype mismatch",
// which Node surfaces as a 500; the error is returned for the same reason.
func moreContacts(limit, offset float64) ([]ContactMessage, error) {
	rows, err := sqldbRead.Query("SELECT "+contactCols+" FROM contact WHERE archived_at IS NULL ORDER BY COALESCE((SELECT MAX(created_at) FROM contact_message WHERE contact_id = contact.id), created_at) DESC LIMIT ? OFFSET ?", limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ContactMessage{}
	for rows.Next() {
		c, err := scanContact(rows.Scan)
		if err != nil {
			continue
		}
		out = append(out, c)
	}
	linkContactSofrehs(out)
	for i := range out {
		out[i].Thread = threadFor(out[i].ID)
	}
	return out, rows.Err()
}

func listContacts(limit int) []ContactMessage {
	rows, _ := moreContacts(float64(limit), 0)
	return rows
}

type SenderContactMessage struct {
	ID        string          `json:"id"`
	Message   string          `json:"message"`
	Reply     *string         `json:"reply"`
	ReplyAt   *int64          `json:"reply_at"`
	CreatedAt int64           `json:"created_at"`
	Thread    []TicketMessage `json:"thread"`
	Closed    bool            `json:"closed"`
}

// contactMessagesForSender: the sender's own messages + admin replies,
// read back on the /about page. Old rows with NULL sender_hash can never
// be answered in-app.
func contactMessagesForSender(senderHash string, limit int) []SenderContactMessage {
	rows, err := sqldbRead.Query("SELECT id, message, reply, reply_at, created_at, closed_at IS NOT NULL FROM contact WHERE sender_hash = ? ORDER BY COALESCE((SELECT MAX(created_at) FROM contact_message WHERE contact_id = contact.id), created_at) DESC LIMIT ?", senderHash, limit)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := []SenderContactMessage{}
	for rows.Next() {
		var c SenderContactMessage
		var reply sql.NullString
		var replyAt sql.NullInt64
		var closed int
		if err := rows.Scan(&c.ID, &c.Message, &reply, &replyAt, &c.CreatedAt, &closed); err != nil {
			continue
		}
		c.Reply = nullStr(reply)
		c.ReplyAt = nullInt(replyAt)
		c.Closed = closed != 0
		out = append(out, c)
	}
	rows.Close()
	for i := range out {
		out[i].Thread = threadFor(out[i].ID)
	}
	return out
}

// replyContact sets (or clears, reply=nil) the admin reply, only where the
// sender can read it back (sender_hash present); marks the message read
// either way. Returns whether a row was updated.
func replyContact(id string, reply *string) bool {
	var replyAt *int64
	if reply != nil {
		now := nowMs()
		replyAt = &now
	}
	res, err := sqldb.Exec("UPDATE contact SET reply = ?, reply_at = ?, read = 1 WHERE id = ? AND sender_hash IS NOT NULL", reply, replyAt, id)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	if n > 0 && reply != nil {
		_, _ = sqldb.Exec("INSERT INTO contact_message (id, contact_id, sender, message, created_at) VALUES (?, ?, 'admin', ?, ?)",
			newID(), id, *reply, *replyAt)
	}
	return n > 0
}

func setContactRead(id string, read bool) {
	v := 0
	if read {
		v = 1
	}
	_, _ = sqldb.Exec("UPDATE contact SET read = ? WHERE id = ?", v, id)
}

func markAllContactsRead(orders bool) {
	cond := "NOT (" + orderRelatedExpr + ")"
	if orders {
		cond = "(" + orderRelatedExpr + ")"
	}
	_, _ = sqldb.Exec("UPDATE contact SET read = 1 WHERE read = 0 AND archived_at IS NULL AND " + cond)
}

// ── Admin ──────────────────────────────────────────────────────────

// Tehran day boundaries as fixed UTC+3:30 offsets (Iran dropped DST in 2022)
const (
	tehranOffsetMs = int64(12_600_000)
	dayMs          = int64(86_400_000)
)

func dayIndex(t int64) int64 { return floorDiv(t+tehranOffsetMs, dayMs) }
func dayStart(t int64) int64 { return dayIndex(t)*dayMs - tehranOffsetMs }

func floorDiv(a, b int64) int64 {
	q := a / b
	if a%b != 0 && (a < 0) != (b < 0) {
		q--
	}
	return q
}

type AdminStats struct {
	Sofrehs      int     `json:"sofrehs"`
	Items        int     `json:"items"`
	SofrehsToday int     `json:"sofrehsToday"`
	ItemsToday   int     `json:"itemsToday"`
	PeopleToday  int     `json:"peopleToday"`
	SofrehsWeek  int     `json:"sofrehsWeek"`
	ItemsWeek    int     `json:"itemsWeek"`
	Pages        int     `json:"pages"`
	FullPages    int     `json:"fullPages"`
	Unread       int     `json:"unread"`
	Contacts     int     `json:"contacts"`
	AvgItems     float64 `json:"avgItems"`
	MaxSofrehs   int     `json:"maxSofrehs"`
}

// adminStats: one grouped sofreh can span several physical rows ("pages");
// admin counts it once.
func adminStats() AdminStats {
	today := dayStart(nowMs())
	week := today - 6*dayMs
	var s AdminStats
	// Page-0 rows stand for one logical sofreh each (group_id is
	// backfilled at startup), so plain counts replace the old
	// COUNT(DISTINCT group_id) scans.
	err := sqldbRead.QueryRow(`
		SELECT
			(SELECT COUNT(*) FROM sofreh WHERE page = 0),
			(SELECT COUNT(*) FROM item),
			(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at >= ?),
			(SELECT COUNT(*) FROM item WHERE created_at >= ?),
			(SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at >= ?),
			(SELECT COUNT(*) FROM item WHERE created_at >= ?),
			(SELECT COUNT(*) FROM sofreh),
			(SELECT COUNT(DISTINCT group_id) FROM sofreh WHERE page > 0),
			(SELECT COUNT(*) FROM contact WHERE read = 0 AND archived_at IS NULL),
			(SELECT COUNT(*) FROM contact WHERE archived_at IS NULL)`,
		today, today, week, week).Scan(
		&s.Sofrehs, &s.Items, &s.SofrehsToday, &s.ItemsToday,
		&s.SofrehsWeek, &s.ItemsWeek, &s.Pages, &s.FullPages, &s.Unread, &s.Contacts)
	if err != nil {
		return s
	}
	s.PeopleToday = cachedGuestsToday()
	if s.Sofrehs > 0 {
		s.AvgItems = math.Round(float64(s.Items)/float64(s.Sofrehs)*10) / 10
	}
	s.MaxSofrehs = maxSofrehs()
	return s
}

type AdminDay struct {
	Day     int64 `json:"day"`
	Sofrehs int   `json:"sofrehs"`
	Items   int   `json:"items"`
}

// adminActivity: newest `days` days, oldest first, zero-filled.
func adminActivity(days int) []AdminDay {
	first := dayIndex(nowMs()) - int64(days) + 1
	since := first*dayMs - tehranOffsetMs
	count := func(name, query string) map[int64]int {
		start := time.Now()
		defer func() {
			log.Printf("dashboard stats query %s took %s", name, time.Since(start).Round(time.Millisecond))
		}()
		rows, err := sqldbRead.Query(query, tehranOffsetMs, dayMs, since)
		if err != nil {
			return map[int64]int{}
		}
		defer rows.Close()
		m := map[int64]int{}
		for rows.Next() {
			var d, n int64
			if err := rows.Scan(&d, &n); err == nil {
				m[d] = int(n)
			}
		}
		return m
	}
	items := count("series.items", "SELECT CAST((created_at + ?) / ? AS INTEGER) AS d, COUNT(*) AS n FROM item WHERE created_at >= ? GROUP BY d")
	sofrehs := count("series.sofrehs", "SELECT CAST((created_at + ?) / ? AS INTEGER) AS d, COUNT(*) AS n FROM sofreh WHERE page = 0 AND created_at >= ? GROUP BY d")
	out := make([]AdminDay, 0, days)
	for i := 0; i < days; i++ {
		d := first + int64(i)
		out = append(out, AdminDay{Day: d*dayMs - tehranOffsetMs, Sofrehs: sofrehs[d], Items: items[d]})
	}
	return out
}

type AdminSofreh struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Design    string `json:"design"`
	CreatedAt int64  `json:"created_at"`
	Items     int    `json:"items"`
	Pages     int    `json:"pages"`
	Last      int64  `json:"last"`
	HideNames bool   `json:"hideNames"`
	Deleted   bool   `json:"deleted,omitempty"`
}

// chainAgg: one aggregate row per logical sofreh (chain). Items are
// aggregated once per physical page (per) and summed across the chain;
// the old shape joined every item to its sofreh and aggregated item
// twice, which cost several full scans of the wide item table.
// "latest" is the chain's last page (highest page, then newest, then
// lowest rowid on ties).
const chainAgg = `per AS MATERIALIZED (
    SELECT sofreh_id, COUNT(*) AS items, MAX(created_at) AS last_item,
      SUM(file_stored IS NOT NULL) AS files, SUM(audio_enc IS NOT NULL) AS voices
    FROM item GROUP BY sofreh_id
  ),
  agg AS MATERIALIZED (
    SELECT c.k, c.pages, c.first_at, c.last_page_at,
      l.id AS latest_id, l.name AS latest_name, l.design AS latest_design, l.hide_names AS latest_hide_names,
      l.created_at AS latest_created_at, l.rid AS latest_rid,
      c.items, c.last_item, c.files, c.voices, c.deleted, COALESCE(li.items, 0) AS latestItems
    FROM (SELECT COALESCE(s.group_id, s.id) AS k, COUNT(*) AS pages, MIN(s.created_at) AS first_at, MAX(s.created_at) AS last_page_at,
        COALESCE(SUM(g.items), 0) AS items, MAX(g.last_item) AS last_item,
        COALESCE(SUM(g.files), 0) AS files, COALESCE(SUM(g.voices), 0) AS voices,
        MAX(s.deleted_at IS NOT NULL) AS deleted
      FROM sofreh s LEFT JOIN per g ON g.sofreh_id = s.id
      GROUP BY k) c
    JOIN (SELECT id, name, design, hide_names, created_at, k, rid FROM (
        SELECT id, name, design, hide_names, created_at, COALESCE(group_id, id) AS k, rowid AS rid,
          ROW_NUMBER() OVER (PARTITION BY COALESCE(group_id, id) ORDER BY page DESC, created_at DESC, rowid ASC) AS rn
        FROM sofreh) WHERE rn = 1) l ON l.k = c.k
    LEFT JOIN per li ON li.sofreh_id = l.id
  )`

func scanAdminSofreh(scan func(...any) error) (AdminSofreh, error) {
	var r AdminSofreh
	var hide, deleted int
	err := scan(&r.ID, &r.Name, &r.Design, &r.CreatedAt, &r.Items, &r.Pages, &r.Last, &hide, &deleted)
	r.HideNames = hide != 0
	r.Deleted = deleted != 0
	return r, err
}

// recentSofrehs: one row per logical sofreh (latest page wins), newest
// activity first.
func recentSofrehs(limit int) []AdminSofreh {
	rows, err := sqldbRead.Query(`
		WITH `+chainAgg+`
		SELECT latest_id AS id, latest_name AS name, latest_design AS design, first_at AS created_at, items, pages,
			MAX(COALESCE(last_item, 0), latest_created_at) AS last, latest_hide_names AS hideNames, deleted
		FROM agg
		WHERE deleted = 0
		ORDER BY last DESC, latest_rid ASC
		LIMIT ?`, limit)
	if err != nil {
		log.Printf("recent sofrehs: %v", err)
		return nil
	}
	defer rows.Close()
	out := []AdminSofreh{}
	for rows.Next() {
		r, err := scanAdminSofreh(rows.Scan)
		if err != nil {
			continue
		}
		out = append(out, r)
	}
	return out
}

type AdminTopSofreh struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Design string `json:"design"`
	Items  int    `json:"items"`
	Pages  int    `json:"pages"`
}

// topSofrehs: busiest logical sofrehs by gift count (pages grouped).
func topSofrehs(limit int) []AdminTopSofreh {
	rows, err := sqldbRead.Query(`
		WITH `+chainAgg+`
		SELECT latest_id AS id, latest_name AS name, latest_design AS design, items, pages, last_page_at AS last
		FROM agg
		WHERE deleted = 0
		ORDER BY items DESC, last DESC, latest_rid ASC
		LIMIT ?`, limit)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := []AdminTopSofreh{}
	for rows.Next() {
		var r AdminTopSofreh
		var last int64
		if err := rows.Scan(&r.ID, &r.Name, &r.Design, &r.Items, &r.Pages, &last); err != nil {
			continue
		}
		out = append(out, r)
	}
	return out
}

type AdminItem struct {
	ID        string `json:"id"`
	Guest     string `json:"guest"`
	Kind      string `json:"kind"`
	Sofreh    string `json:"sofreh"`
	SofrehID  string `json:"sofrehId"`
	CreatedAt int64  `json:"created_at"`
}

const adminItemCols = "i.id, i.guest, i.kind, s.name AS sofreh, s.id AS sofrehId, i.created_at"

func scanAdminItems(rows *sql.Rows) []AdminItem {
	defer rows.Close()
	out := []AdminItem{}
	for rows.Next() {
		var r AdminItem
		if err := rows.Scan(&r.ID, &r.Guest, &r.Kind, &r.Sofreh, &r.SofrehID, &r.CreatedAt); err != nil {
			continue
		}
		out = append(out, r)
	}
	return out
}

// moreItems: all items, newest first (reported included, real names).
// limit/offset float64: admin pagination params pass through untruncated
// (fractional => SQLite datatype mismatch => error, like Node's 500).
func moreItems(limit, offset float64) ([]AdminItem, error) {
	rows, err := sqldbRead.Query(`
		SELECT `+adminItemCols+`
		FROM item i JOIN sofreh s ON s.id = i.sofreh_id
		ORDER BY i.created_at DESC
		LIMIT ? OFFSET ?`, limit, offset)
	if err != nil {
		return nil, err
	}
	return scanAdminItems(rows), nil
}

func recentItems(limit int) []AdminItem {
	rows, _ := moreItems(float64(limit), 0)
	return rows
}

// searchSofrehs: server-side search across ALL logical sofrehs; page 0
// stands for the group (name/design/last base), id points at the latest
// page. q matches page-0 name LIKE %q% with % _ \ escaped. Filters over
// chain aggregates; item counts include reported. Unknown filter behaves
// as "all" here — the handler 400s before calling.
func searchSofrehs(q, filter string, showDeleted bool, limit, offset float64) (int, []AdminSofreh, error) {
	filterSQL := map[string]string{
		"all":    "1 = 1",
		"empty":  "g.items = 0",
		"full":   "g.latestItems >= " + strconv.Itoa(maxItems),
		"multi":  "g.pages > 1",
		"files":  "g.files > 0",
		"voice":  "g.voices > 0",
		"upload": "g.design = 'upload'",
	}[filter]
	if filterSQL == "" {
		filterSQL = "1 = 1"
	}
	esc := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q)
	pattern := "%" + esc + "%"

	// With a name query, aggregate only the matching chains: the old
	// shape ran the full chainAgg over every item (~0.5s at 98k items
	// on the live server) for every distinct keystroke, even when the
	// name matched a handful of sofrehs. Candidates are the page-0
	// rows whose name matches; pages/per then touch only those
	// chains. A filter-only search (empty q) still needs every chain.
	var inner string
	var innerParams []any
	if q != "" {
		inner = `WITH cand AS MATERIALIZED (
        SELECT id, name, design, created_at, rowid AS rid, COALESCE(group_id, id) AS k
        FROM sofreh WHERE page = 0 AND name LIKE ? ESCAPE '\'
      ),
      pages AS MATERIALIZED (
        SELECT s.id, COALESCE(s.group_id, s.id) AS k, s.page, s.created_at,
          s.name, s.design, s.hide_names, s.deleted_at, s.rowid AS rid
        FROM sofreh s WHERE COALESCE(s.group_id, s.id) IN (SELECT k FROM cand)
      ),
      per AS MATERIALIZED (
        SELECT sofreh_id, COUNT(*) AS items, MAX(created_at) AS last_item,
          SUM(file_stored IS NOT NULL) AS files, SUM(audio_enc IS NOT NULL) AS voices
        FROM item WHERE sofreh_id IN (SELECT id FROM pages) GROUP BY sofreh_id
      ),
      agg AS MATERIALIZED (
        SELECT c.k, c.pages, c.first_at,
          l.id AS latest_id, l.hide_names AS latest_hide_names,
          c.items, c.last_item, c.files, c.voices, c.deleted, COALESCE(li.items, 0) AS latestItems
        FROM (SELECT p.k, COUNT(*) AS pages, MIN(p.created_at) AS first_at,
            COALESCE(SUM(g.items), 0) AS items, MAX(g.last_item) AS last_item,
            COALESCE(SUM(g.files), 0) AS files, COALESCE(SUM(g.voices), 0) AS voices,
            MAX(p.deleted_at IS NOT NULL) AS deleted
          FROM pages p LEFT JOIN per g ON g.sofreh_id = p.id
          GROUP BY p.k) c
        JOIN (SELECT id, hide_names, k FROM (
            SELECT id, hide_names, k,
              ROW_NUMBER() OVER (PARTITION BY k ORDER BY page DESC, created_at DESC, rid ASC) AS rn
            FROM pages) WHERE rn = 1) l ON l.k = c.k
        LEFT JOIN per li ON li.sofreh_id = l.id
      )
      SELECT a.latest_id AS id, s.name, s.design, a.first_at AS created_at, a.items, a.pages,
        MAX(COALESCE(a.last_item, 0), s.created_at) AS last, a.latestItems, a.files, a.voices, s.rid AS rid, a.latest_hide_names AS hideNames, a.deleted
      FROM cand s
      JOIN agg a ON a.k = s.k`
		innerParams = []any{pattern}
	} else {
		inner = `WITH ` + chainAgg + `
      SELECT a.latest_id AS id, s.name, s.design, a.first_at AS created_at, a.items, a.pages,
        MAX(COALESCE(a.last_item, 0), s.created_at) AS last, a.latestItems, a.files, a.voices, s.rowid AS rid, a.latest_hide_names AS hideNames, a.deleted
      FROM sofreh s
      JOIN agg a ON a.k = COALESCE(s.group_id, s.id)
      WHERE s.page = 0 AND s.name LIKE ? ESCAPE '\'`
		innerParams = []any{pattern}
	}
	where := `WHERE ` + filterSQL
	if !showDeleted {
		// Owner soft-deleted (restorable for a day, then purged):
		// hidden from the panel list unless explicitly shown.
		where += ` AND g.deleted = 0`
	}
	rows, err := sqldbRead.Query(`
		SELECT g.id, g.name, g.design, g.created_at, g.items, g.pages, g.last, g.hideNames, g.deleted, COUNT(*) OVER () AS total
		FROM (`+inner+`) g
		`+where+`
		ORDER BY g.last DESC, g.rid ASC
		LIMIT ? OFFSET ?`, append(append([]any{}, innerParams...), limit, offset)...)
	if err != nil {
		return 0, nil, err
	}
	{
		out := []AdminSofreh{}
		total := 0
		for rows.Next() {
			var r AdminSofreh
			var hide, deleted int
			if err := rows.Scan(&r.ID, &r.Name, &r.Design, &r.CreatedAt, &r.Items, &r.Pages, &r.Last, &hide, &deleted, &total); err != nil {
				continue
			}
			r.HideNames = hide != 0
			r.Deleted = deleted != 0
			out = append(out, r)
		}
		rows.Close()
		if len(out) > 0 {
			return total, out, nil
		}
	}
	// empty page: count-only fallback so total stays correct past the end
	var total int
	err = sqldbRead.QueryRow(`
		SELECT COUNT(*) AS n FROM (`+inner+`) g `+where, innerParams...).Scan(&total)
	if err != nil {
		return 0, nil, err
	}
	return total, []AdminSofreh{}, nil
}

type AdminGuest struct {
	ID        string `json:"id"`
	Guest     string `json:"guest"`
	Kind      string `json:"kind"`
	Page      int    `json:"page"`
	CreatedAt int64  `json:"created_at"`
	Voice     bool   `json:"voice"`
	File      bool   `json:"file"`
	Reported  bool   `json:"reported"`
}

// guestsOfChain: who placed what on one logical sofreh, chain-wide,
// newest first, rows capped at 500 (total is the full chain count).
// Message text is never selected; hide-names does not affect this view.
// Caller checks the sofreh exists (and is not hidden) first.
func guestsOfChain(id string) (int, []AdminGuest) {
	groupID := groupIDOf(id)
	if groupID == "" {
		groupID = id
	}
	rows, err := sqldbRead.Query(`
		SELECT i.id, i.guest, i.kind, s.page, i.created_at,
			(i.audio_enc IS NOT NULL) AS voice, (i.file_stored IS NOT NULL) AS file, i.reported
		FROM item i JOIN sofreh s ON s.id = i.sofreh_id
		WHERE s.group_id = ? OR s.id = ?
		ORDER BY i.created_at DESC
		LIMIT 500`, groupID, groupID)
	out := []AdminGuest{}
	if err == nil {
		for rows.Next() {
			var g AdminGuest
			var voice, file, reported int
			if err := rows.Scan(&g.ID, &g.Guest, &g.Kind, &g.Page, &g.CreatedAt, &voice, &file, &reported); err != nil {
				continue
			}
			g.Voice = voice != 0
			g.File = file != 0
			g.Reported = reported != 0
			out = append(out, g)
		}
		rows.Close()
	}
	var total int
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE s.group_id = ? OR s.id = ?", groupID, groupID).Scan(&total)
	return total, out
}

// ── Hourly activity (Tehran) ───────────────────────────────────────

type HourlyCount struct {
	Hour int `json:"hour"`
	N    int `json:"n"`
}

type HourlyData struct {
	Hours []HourlyCount `json:"hours"`
	Top5  []HourlyCount `json:"top5"`
	Total int           `json:"total"`
}

func validHourScope(scope string) bool {
	switch scope {
	case "today", "yesterday", "week", "all":
		return true
	}
	return false
}

// hourScopeBounds: Tehran day bounds [from, to) in epoch ms; nil = open.
func hourScopeBounds(scope string) (from, to *int64) {
	todayStart := dayStart(nowMs())
	switch scope {
	case "today":
		return &todayStart, nil
	case "yesterday":
		y := todayStart - dayMs
		return &y, &todayStart
	case "week":
		w := todayStart - 6*dayMs
		return &w, nil
	default: // all
		return nil, nil
	}
}

const hourSQL = "CAST(((created_at + 12600000) % 86400000) / 3600000 AS INTEGER)"

// hourlyCounts: item counts (reported included) by Tehran hour within
// [from, to); only hours with items are returned.
func hourlyCounts(from, to *int64) []HourlyCount {
	var where []string
	var params []any
	if from != nil {
		where = append(where, "created_at >= ?")
		params = append(params, *from)
	}
	if to != nil {
		where = append(where, "created_at < ?")
		params = append(params, *to)
	}
	clause := ""
	if len(where) > 0 {
		clause = "WHERE " + strings.Join(where, " AND ")
	}
	rows, err := sqldbRead.Query("SELECT "+hourSQL+" AS hour, COUNT(*) AS n FROM item "+clause+" GROUP BY hour ORDER BY hour", params...)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := []HourlyCount{}
	for rows.Next() {
		var c HourlyCount
		if err := rows.Scan(&c.Hour, &c.N); err == nil {
			out = append(out, c)
		}
	}
	return out
}

// hourlyActivity: 24 zero-filled hours, top5 (n>0, n DESC, hour ASC), total.
func hourlyActivity(scope string) HourlyData {
	from, to := hourScopeBounds(scope)
	byHour := map[int]int{}
	for _, c := range hourlyCounts(from, to) {
		byHour[c.Hour] = c.N
	}
	hours := make([]HourlyCount, 24)
	total := 0
	for h := 0; h < 24; h++ {
		hours[h] = HourlyCount{Hour: h, N: byHour[h]}
		total += byHour[h]
	}
	top := []HourlyCount{}
	for _, c := range hours {
		if c.N > 0 {
			top = append(top, c)
		}
	}
	sort.Slice(top, func(i, j int) bool {
		if top[i].N != top[j].N {
			return top[i].N > top[j].N
		}
		return top[i].Hour < top[j].Hour
	})
	if len(top) > 5 {
		top = top[:5]
	}
	return HourlyData{Hours: hours, Top5: top, Total: total}
}

// hourItems: items placed in one Tehran hour within a scope, newest first.
func hourItems(scope string, hour int, limit, offset float64) (int, []AdminItem, error) {
	from, to := hourScopeBounds(scope)
	where := []string{"CAST(((i.created_at + 12600000) % 86400000) / 3600000 AS INTEGER) = ?"}
	params := []any{hour}
	if from != nil {
		where = append(where, "i.created_at >= ?")
		params = append(params, *from)
	}
	if to != nil {
		where = append(where, "i.created_at < ?")
		params = append(params, *to)
	}
	clause := "WHERE " + strings.Join(where, " AND ")
	var total int
	_ = sqldbRead.QueryRow("SELECT COUNT(*) FROM item i "+clause, params...).Scan(&total)
	rows, err := sqldbRead.Query(`
		SELECT `+adminItemCols+`
		FROM item i JOIN sofreh s ON s.id = i.sofreh_id `+clause+`
		ORDER BY i.created_at DESC
		LIMIT ? OFFSET ?`, append(params, limit, offset)...)
	if err != nil {
		return total, nil, err
	}
	return total, scanAdminItems(rows), nil
}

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

// ── Storage stats ──────────────────────────────────────────────────

type DirStats struct {
	Count int64 `json:"count"`
	Bytes int64 `json:"bytes"`
}

type StorageStats struct {
	Photos DirStats `json:"photos"`
	Audio  DirStats `json:"audio"`
	Files  DirStats `json:"files"`
	Source string   `json:"source"` // "s3" | "local"
}

// s3ListPrefix is the hook for the S3 agent (s3.go): list one prefix
// ("uploads/", "audio/", "files/") and return its count+bytes, ok=false
// on any failure/disabled. When nil or any prefix fails, storageStats
// falls back to scanning the local dirs, like db.ts.
var s3ListPrefix func(prefix string) (DirStats, bool)

func dirStats(dir string) DirStats {
	var st DirStats
	entries, err := os.ReadDir(dir)
	if err != nil {
		return st
	}
	for _, e := range entries {
		if info, err := e.Info(); err == nil && info.Mode().IsRegular() {
			st.Count++
			st.Bytes += info.Size()
		}
	}
	return st
}

// fetchStorageStats returns the stats plus whether they are
// authoritative: an S3 total, or a local scan when S3 is disabled.
// When S3 is configured but a listing fails, the local scan comes
// back as a placeholder with ok=false so callers keep the previous
// S3 numbers instead of replacing them with the small local subset.
func fetchStorageStats() (StorageStats, bool) {
	if s3ListPrefix != nil && s3Enabled() {
		// The three prefix listings are independent network calls;
		// running them in sequence tripled the wait on a cold cache.
		var photos, audio, files DirStats
		var ok1, ok2, ok3 bool
		var wg sync.WaitGroup
		wg.Add(3)
		go func() { defer wg.Done(); photos, ok1 = s3ListPrefix("uploads/") }()
		go func() { defer wg.Done(); audio, ok2 = s3ListPrefix("audio/") }()
		go func() { defer wg.Done(); files, ok3 = s3ListPrefix("files/") }()
		wg.Wait()
		if ok1 && ok2 && ok3 {
			return StorageStats{Photos: photos, Audio: audio, Files: files, Source: "s3"}, true
		}
		return localStorageStats(), false
	}
	return localStorageStats(), true
}

func localStorageStats() StorageStats {
	return StorageStats{
		Photos: dirStats(uploadDir()),
		Audio:  dirStats(audioDir()),
		Files:  dirStats(fileDir()),
		Source: "local",
	}
}

var (
	storageMu       sync.Mutex
	storageCache    *StorageStats
	storageCacheAt  int64
	storageRetryAt  int64
	storageInflight bool
)

// swrCache is a tiny stale-while-revalidate cache for admin aggregates:
// the first call computes, later calls return instantly and refresh in
// the background once the value is older than the TTL. Dashboard numbers
// a few seconds old are fine; a 1.6s wait on every click is not.
type swrCache[T any] struct {
	mu       sync.Mutex
	value    *T
	at       int64
	inflight bool
}

func (c *swrCache[T]) get(ttlMs int64, fetch func() T) T {
	c.mu.Lock()
	if c.value != nil {
		v := *c.value
		if nowMs()-c.at >= ttlMs && !c.inflight {
			c.inflight = true
			go func() {
				fresh := fetch()
				c.mu.Lock()
				c.value = &fresh
				c.at = nowMs()
				c.inflight = false
				c.mu.Unlock()
			}()
		}
		c.mu.Unlock()
		return v
	}
	// Only the first caller should run a cold query. This lock belongs
	// to one cache entry, so unrelated reports can still run concurrently.
	defer c.mu.Unlock()
	v := fetch()
	c.value = &v
	c.at = nowMs()
	return v
}

// prime stores a freshly computed value (used by the background
// dashboard refresh, which computes guest counts directly instead
// of accepting a stale SWR value into a fresh snapshot).
func (c *swrCache[T]) prime(v T) {
	c.mu.Lock()
	c.value = &v
	c.at = nowMs()
	c.mu.Unlock()
}

// peekOrPrime never blocks: a cold cache returns the zero value and
// primes in the background. Request paths use it so a deploy cannot
// make the first admin load pay a distinct scan; the background
// dashboard refresh uses get() and stores the real numbers.
func (c *swrCache[T]) peekOrPrime(ttlMs int64, fetch func() T) T {
	c.mu.Lock()
	if c.value != nil {
		v := *c.value
		stale := nowMs()-c.at >= ttlMs
		if stale && !c.inflight {
			c.inflight = true
			go func() {
				fresh := fetch()
				c.mu.Lock()
				c.value = &fresh
				c.at = nowMs()
				c.inflight = false
				c.mu.Unlock()
			}()
		}
		c.mu.Unlock()
		return v
	}
	if !c.inflight {
		c.inflight = true
		go func() {
			fresh := fetch()
			c.mu.Lock()
			c.value = &fresh
			c.at = nowMs()
			c.inflight = false
			c.mu.Unlock()
		}()
	}
	c.mu.Unlock()
	var zero T
	return zero
}

// warmStorageStats fills the storage cache in the background at startup
// so the first dashboard load after a deploy never waits on an S3 listing.
func warmStorageStats() { go storageStats() }

// storageStats: 5min cache, stale-while-revalidate. Callers never
// block on a listing: Parspack lists at roughly 8ms per object, so a
// full refresh takes tens of seconds in the background. Until the
// first refresh lands, the local scan is served as a placeholder.
func storageStats() StorageStats {
	storageMu.Lock()
	if storageCache == nil {
		refreshStorageStatsLocked()
		storageMu.Unlock()
		return localStorageStats()
	}
	stats := *storageCache
	if nowMs()-storageCacheAt >= 300_000 {
		refreshStorageStatsLocked()
	}
	storageMu.Unlock()
	return stats
}

// refreshStorageStatsLocked starts one background refresh unless one
// is already running or the last failure is still in its backoff.
// Caller holds storageMu.
func refreshStorageStatsLocked() {
	if storageInflight || nowMs() < storageRetryAt {
		return
	}
	storageInflight = true
	go func() {
		stats, ok := fetchStorageStats()
		storageMu.Lock()
		storageInflight = false
		if ok {
			storageCache = &stats
			storageCacheAt = nowMs()
			storageRetryAt = 0
		} else {
			// Keep the previous S3 numbers; retry in 30s.
			storageRetryAt = nowMs() + 30_000
		}
		storageMu.Unlock()
	}()
}

func setPublic(id string, on bool) bool {
	group := groupIDOf(id)
	if group == "" {
		group = id
	}
	_, err := sqldb.Exec("UPDATE sofreh SET is_public=? WHERE group_id=? OR id=?", on, group, group)
	if err == nil {
		carpetCache.Lock()
		carpetCache.until = time.Time{}
		carpetCache.Unlock()
		bustPublicPageCache()
	}
	return err == nil
}

type publicSofreh struct {
	ID     string  `json:"id"`
	Name   string  `json:"name"`
	Design string  `json:"design"`
	Image  *string `json:"image"`
	Snow   bool    `json:"snow"`
}

func publicSofrehs() ([]publicSofreh, error) {
	rows, err := sqldbRead.Query(`SELECT s.id,s.name,s.design,s.image,
 s.snow_paid AND s.snow_enabled
 FROM sofreh s WHERE s.is_public=1 AND s.page=0 AND s.deleted_at IS NULL
 ORDER BY s.created_at DESC,s.id LIMIT 5000`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []publicSofreh{}
	for rows.Next() {
		var s publicSofreh
		if err := rows.Scan(&s.ID, &s.Name, &s.Design, &s.Image, &s.Snow); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func setCat(id string, on bool) bool {
	group := groupIDOf(id)
	if group == "" {
		group = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET cat = ? WHERE (group_id = ? OR id = ?) AND cat_paid = 1", on, group, group)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	boardCacheBust(group)
	return n > 0
}

func validCatPosition(p string) bool {
	switch p {
	case "bottom-left", "bottom-right", "middle-left", "middle-right", "top-left", "top-right":
		return true
	}
	return false
}

// setCatSettings stores whether guests may drag the cat and, when the
// owner tapped a spot on the sofreh preview, that exact point (percent
// of the guest viewport). A nil point keeps the saved corner position.
func setCatSettings(id string, movable bool, x, y *float64) bool {
	group := groupIDOf(id)
	if group == "" {
		group = id
	}
	var res sql.Result
	var err error
	if x != nil && y != nil {
		res, err = sqldb.Exec("UPDATE sofreh SET cat_movable = ?, cat_x = ?, cat_y = ? WHERE (group_id = ? OR id = ?) AND cat_paid = 1", movable, *x, *y, group, group)
	} else {
		res, err = sqldb.Exec("UPDATE sofreh SET cat_movable = ? WHERE (group_id = ? OR id = ?) AND cat_paid = 1", movable, group, group)
	}
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	boardCacheBust(group)
	return n > 0
}

func setCatPosition(id, position string) bool {
	group := groupIDOf(id)
	if group == "" {
		group = id
	}
	res, err := sqldb.Exec("UPDATE sofreh SET cat_position = ? WHERE (group_id = ? OR id = ?) AND cat_paid = 1", position, group, group)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	boardCacheBust(group)
	return n > 0
}
