package app

import (
	"database/sql"
	"os"
	"path/filepath"
	"strings"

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
		CREATE TABLE IF NOT EXISTS admin_role (
   username TEXT PRIMARY KEY REFERENCES admin_user(username) ON DELETE CASCADE,
   role TEXT NOT NULL CHECK(role IN ('manager','support','finance','analyst'))
  );
  CREATE TABLE IF NOT EXISTS admin_audit (
   id INTEGER PRIMARY KEY,
   username TEXT NOT NULL,
   action TEXT NOT NULL,
   target TEXT NOT NULL,
   created_at INTEGER NOT NULL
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
		"CREATE INDEX IF NOT EXISTS item_reported ON item(sofreh_id) WHERE reported=1",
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
	return ensureTicketWorkflowSchema()
}
