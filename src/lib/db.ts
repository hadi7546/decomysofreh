import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto"
import { promisify } from "node:util"
import { mkdirSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

import { DATA_DIR, HIDDEN, MAX_ITEMS, MOVE_WINDOW_MS } from "@/lib/config"
import { listS3Prefix, s3Enabled, type S3PrefixStats } from "@/lib/s3"
import { CARPETS, ITEMS, type CarpetKey, type PublicItem, type Sofreh } from "@/lib/catalog"
import { nearestFreeSpot } from "@/lib/placement"

// Async scrypt (libuv threadpool) so password hashing never blocks the
// event loop. Same default params and output as the sync variant, so
// existing stored hashes verify unchanged.
const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>

export const UPLOAD_DIR = join(/*turbopackIgnore: true*/ DATA_DIR, "uploads")
export const FILE_DIR = join(/*turbopackIgnore: true*/ DATA_DIR, "files")
export const AUDIO_DIR = join(/*turbopackIgnore: true*/ DATA_DIR, "audio")

let conn: DatabaseSync | undefined
function db() {
  if (conn) return conn
  mkdirSync(UPLOAD_DIR, { recursive: true })
  mkdirSync(FILE_DIR, { recursive: true })
  mkdirSync(AUDIO_DIR, { recursive: true })
  conn = new DatabaseSync(join(/*turbopackIgnore: true*/ DATA_DIR, "sofreh.db"))
  conn.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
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
    CREATE UNIQUE INDEX IF NOT EXISTS item_guest ON item (sofreh_id, guest_hash);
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
    CREATE TABLE IF NOT EXISTS admin_session (
      token_hash TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
  // E2E columns (added later; ALTER fails harmlessly once they exist)
  for (const col of ["sofreh ADD COLUMN kdf_salt TEXT", "sofreh ADD COLUMN pub_key TEXT", "sofreh ADD COLUMN wrapped_key TEXT", "item ADD COLUMN enc TEXT"]) {
    try {
      conn.exec("ALTER TABLE " + col)
    } catch {}
  }
  // Paged sofrehs: one logical sofreh spans several physical rows ("pages")
  for (const col of ["sofreh ADD COLUMN group_id TEXT", "sofreh ADD COLUMN page INTEGER NOT NULL DEFAULT 0"]) {
    try {
      conn.exec("ALTER TABLE " + col)
    } catch {}
  }
  // Attached files (owner-only): original name for display/download, stored name is a random hex with no extension
  for (const col of ["item ADD COLUMN file_name TEXT", "item ADD COLUMN file_stored TEXT", "item ADD COLUMN file_size INTEGER", "item ADD COLUMN file_type TEXT"]) {
    try {
      conn.exec("ALTER TABLE " + col)
    } catch {}
  }
  // Sealed voice notes (owner-only, after unlock): ciphertext in AUDIO_DIR under a random hex name,
  // metadata (ephemeral key, IV, mime) as JSON in audio_enc
  for (const col of ["item ADD COLUMN audio_stored TEXT", "item ADD COLUMN audio_enc TEXT"]) {
    try {
      conn.exec("ALTER TABLE " + col)
    } catch {}
  }
  // In-app support replies: only the sender cookie hash is stored, never the token.
  // Older contact rows keep a NULL sender_hash and cannot be answered in-app.
  for (const col of ["contact ADD COLUMN reply TEXT", "contact ADD COLUMN reply_at INTEGER", "contact ADD COLUMN sender_hash TEXT", "contact ADD COLUMN telegram TEXT"]) {
    try {
      conn.exec("ALTER TABLE " + col)
    } catch {}
  }
  conn.exec("CREATE INDEX IF NOT EXISTS contact_sender ON contact (sender_hash, created_at)")
  // Referral source: the logical sofreh a new sofreh was created from
  // (guest tapped «سفره خودتو بنداز» there). NULL = direct or unknown;
  // rows from before this column existed stay NULL.
  try {
    conn.exec("ALTER TABLE sofreh ADD COLUMN referrer_id TEXT")
  } catch {}
  conn.exec("CREATE INDEX IF NOT EXISTS sofreh_referrer ON sofreh (referrer_id)")
  // Owner option: hide guest names from everyone on the guest page.
  // Chain-wide (set on every page); default off, existing sofrehs unchanged.
  try {
    conn.exec("ALTER TABLE sofreh ADD COLUMN hide_names INTEGER NOT NULL DEFAULT 0")
  } catch {}
  // chain lookups (sofrehPages, countChainItems, guestItemInChain) and
  // time-ordered admin lists (recentItems, hourItems) without full scans
  conn.exec("CREATE INDEX IF NOT EXISTS sofreh_group ON sofreh (group_id)")
  conn.exec("CREATE INDEX IF NOT EXISTS item_created ON item (created_at)")
  // existing sofrehs are single-page groups of their own
  conn.exec("UPDATE sofreh SET group_id = id, page = 0 WHERE group_id IS NULL")
  // Prepared-statement cache: every helper below used to re-prepare its SQL
  // on every call (~20-45us of the ~50-150us a hot query costs). Statements
  // are reusable across calls; the SQL set is fixed in this file, so the
  // cache stays bounded.
  const stmts = new Map<string, ReturnType<DatabaseSync["prepare"]>>()
  const prepare = conn.prepare.bind(conn)
  conn.prepare = (sql: string) => {
    let stmt = stmts.get(sql)
    if (!stmt) {
      stmt = prepare(sql)
      stmts.set(sql, stmt)
    }
    return stmt
  }
  return conn
}

export const newId = () => randomBytes(12).toString("hex")
const hash = (token: string) => createHash("sha256").update(token).digest()

const SESSION_MS = 30 * 24 * 60 * 60_000
const ADMIN_SESSION_MS = 7 * 24 * 60 * 60_000

export type Keys = { kdfSalt: string; authKey: string; pubKey: string; wrappedKey: string }

// Total logical sofrehs (continuation pages share a group_id and count once)
export function logicalSofrehCount() {
  return (
    db()
      .prepare("SELECT (SELECT COUNT(DISTINCT group_id) FROM sofreh WHERE group_id IS NOT NULL) + (SELECT COUNT(*) FROM sofreh WHERE group_id IS NULL) AS n")
      .get() as { n: number }
  ).n
}

// Sofreh cap, admin-editable (settings.max_sofrehs). Default 3000; 0 = unlimited.
export function maxSofrehs() {
  const raw = getSetting("max_sofrehs")
  if (raw === null) return 3000
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 ? n : 3000
}

export function sofrehCapReached() {
  const cap = maxSofrehs()
  return cap > 0 && logicalSofrehCount() >= cap
}

// Home-page variant: the count is cached for 30s so the landing stays cheap
// under traffic. The cap itself is read fresh, so raising it in admin takes
// effect on the next render; only the count can lag.
let capCache: { at: number; count: number } | null = null
export function sofrehCapReachedCached() {
  const cap = maxSofrehs()
  if (cap === 0) return false
  if (!capCache || Date.now() - capCache.at > 30_000) capCache = { at: Date.now(), count: logicalSofrehCount() }
  return capCache.count >= cap
}

// The server only ever sees authKey (derived in the browser), never the password or the private key.
// Returns null when the sofreh cap is reached; the check and the insert are
// synchronous with no await between, so simultaneous creations cannot both
// slip past the cap.
export async function createSofreh(name: string, design: string, image: string | null, k: Keys, referrerId: string | null = null) {
  if (sofrehCapReached()) return null
  const id = newId()
  const salt = randomBytes(16)
  const hash = (await scryptAsync(k.authKey, salt, 32)).toString("hex")
  // cap re-checked synchronously with the insert (no await between), so
  // simultaneous creations cannot both slip past the cap while hashing
  if (sofrehCapReached()) return null
  db()
    .prepare("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, kdf_salt, pub_key, wrapped_key, group_id, page, referrer_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)")
    .run(id, salt.toString("hex"), hash, name, design, image, Date.now(), k.kdfSalt, k.pubKey, k.wrappedKey, id, referrerId)
  return id
}

// A ?from= value naming an existing sofreh (any page of it) resolves to that
// chain's logical id; anything else is not a referral. Never an error:
// a bad or stale link still creates the sofreh, just counted as direct.
export function resolveReferrer(from: unknown): string | null {
  if (typeof from !== "string" || !from || from.length > 64 || HIDDEN.has(from)) return null
  const row = db().prepare("SELECT COALESCE(group_id, id) AS k FROM sofreh WHERE id = ?").get(from) as { k: string } | undefined
  return row && !HIDDEN.has(row.k) ? row.k : null
}

export function ownerKeys(id: string) {
  if (HIDDEN.has(id)) return undefined
  const row = db().prepare("SELECT kdf_salt, wrapped_key FROM sofreh WHERE id = ?").get(id) as { kdf_salt: string | null; wrapped_key: string | null } | undefined
  return row && { kdfSalt: row.kdf_salt, wrappedKey: row.wrapped_key }
}

// Legacy sofreh: password was just verified. Seal every plaintext message to the new key and wipe the plaintext.
// A paged sofreh migrates as a whole group: every page gets the new keys and every page's messages get sealed,
// otherwise later pages would stay plaintext and end up with different keys than the first page.
export async function migrateSofreh(id: string, k: Keys, sealText: (text: string) => Promise<string>) {
  const salt = randomBytes(16)
  const ownerHash = (await scryptAsync(k.authKey, salt, 32)).toString("hex")
  const groupId = groupIdOf(id) ?? id
  // match the group, or the sofreh itself when its group_id is still NULL (not yet backfilled)
  const plain = () => db().prepare("SELECT id, message FROM item WHERE sofreh_id IN (SELECT id FROM sofreh WHERE group_id = ? OR id = ?) AND enc IS NULL").all(groupId, groupId) as { id: string; message: string }[]
  const apply = async (rows: { id: string; message: string }[], withKeys: boolean) => {
    const sealed = await Promise.all(rows.map(async (r) => [r.id, await sealText(r.message)] as const))
    const d = db()
    d.exec("BEGIN IMMEDIATE")
    try {
      if (withKeys)
        d.prepare("UPDATE sofreh SET owner_salt = ?, owner_hash = ?, kdf_salt = ?, pub_key = ?, wrapped_key = ? WHERE group_id = ? OR id = ?").run(
          salt.toString("hex"),
          ownerHash,
          k.kdfSalt,
          k.pubKey,
          k.wrappedKey,
          groupId,
          groupId,
        )
      for (const [itemId, enc] of sealed) d.prepare("UPDATE item SET enc = ?, message = '' WHERE id = ? AND enc IS NULL").run(enc, itemId)
      d.exec("COMMIT")
    } catch (e) {
      d.exec("ROLLBACK")
      throw e
    }
  }
  await apply(plain(), true)
  // a guest may have posted plaintext while we sealed; guests see the public key from now on
  const late = plain()
  if (late.length) await apply(late, false)
  db().exec("PRAGMA wal_checkpoint(TRUNCATE)")
}

export function getSofreh(id: string): Sofreh | undefined {
  if (HIDDEN.has(id)) return undefined
  const row = db().prepare("SELECT id, name, design, image, pub_key AS pubKey, hide_names AS hideNames FROM sofreh WHERE id = ?").get(id) as (Omit<Sofreh, "hideNames"> & { hideNames: number }) | undefined
  return row && { ...row, hideNames: !!row.hideNames }
}

export function groupIdOf(id: string): string | null {
  const row = db().prepare("SELECT group_id FROM sofreh WHERE id = ?").get(id) as { group_id: string | null } | undefined
  return row?.group_id ?? null
}

// all pages of the logical sofreh this id belongs to, in page order
// (a sofreh whose group_id is still NULL counts as its own single-page group)
export function sofrehPages(id: string): Sofreh[] {
  const groupId = groupIdOf(id) ?? id
  return db()
    .prepare("SELECT id, name, design, image, pub_key AS pubKey, hide_names AS hideNames FROM sofreh WHERE group_id = ? OR id = ? ORDER BY page ASC, created_at ASC")
    .all(groupId, groupId)
    .map((r) => ({ ...(r as object), hideNames: !!(r as { hideNames: number }).hideNames }) as Sofreh)
}

// a new physical page for the same logical sofreh; copies the owner keys so E2E decryption keeps working
export function createContinuation(sofreh: Sofreh): string | null {
  const d = db()
  const row = d.prepare("SELECT owner_salt, owner_hash, kdf_salt, pub_key, wrapped_key, group_id, hide_names FROM sofreh WHERE id = ?").get(sofreh.id) as
    | { owner_salt: string; owner_hash: string; kdf_salt: string | null; pub_key: string | null; wrapped_key: string | null; group_id: string | null; hide_names: number }
    | undefined
  if (!row) return null
  const groupId = row.group_id ?? sofreh.id
  const maxPage = (d.prepare("SELECT COALESCE(MAX(page), 0) AS m FROM sofreh WHERE group_id = ? OR id = ?").get(groupId, groupId) as { m: number }).m
  const id = newId()
  d.prepare("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, kdf_salt, pub_key, wrapped_key, group_id, page, hide_names) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, row.owner_salt, row.owner_hash, sofreh.name, sofreh.design, sofreh.image, Date.now(), row.kdf_salt, row.pub_key, row.wrapped_key, groupId, maxPage + 1, row.hide_names)
  return id
}

// Owner toggle: hide guest names from everyone. Chain-wide, so every page
// of the logical sofreh gets the same value and reads stay consistent.
export function setHideNames(id: string, hide: boolean) {
  const groupId = groupIdOf(id) ?? id
  db().prepare("UPDATE sofreh SET hide_names = ? WHERE group_id = ? OR id = ?").run(hide ? 1 : 0, groupId, groupId)
  return hide
}

// secret is the raw password for legacy sofrehs, authKey for E2E ones
export async function checkPassword(id: string, password: string) {
  if (HIDDEN.has(id)) return false
  const row = db().prepare("SELECT owner_salt, owner_hash FROM sofreh WHERE id = ?").get(id) as { owner_salt: string; owner_hash: string } | undefined
  // unknown sofreh still pays for a scrypt so timing does not reveal which ids exist
  const salt = Buffer.from(row?.owner_salt ?? "00".repeat(16), "hex")
  const hash = await scryptAsync(password, salt, 32)
  return !!row && timingSafeEqual(hash, Buffer.from(row.owner_hash, "hex"))
}

export function newSession(sofrehId: string) {
  const token = randomBytes(32).toString("base64url")
  db().prepare("DELETE FROM session WHERE expires_at < ?").run(Date.now())
  // rotate: a fresh login invalidates every earlier session for this sofreh
  db().prepare("DELETE FROM session WHERE sofreh_id = ?").run(sofrehId)
  db().prepare("INSERT INTO session (token_hash, sofreh_id, expires_at) VALUES (?, ?, ?)").run(hash(token).toString("hex"), sofrehId, Date.now() + SESSION_MS)
  return token
}

export function hasSession(sofrehId: string, token: string | undefined) {
  if (!token || token.length > 100 || HIDDEN.has(sofrehId)) return false
  const row = db().prepare("SELECT 1 FROM session WHERE token_hash = ? AND sofreh_id = ? AND expires_at > ?").get(hash(token).toString("hex"), sofrehId, Date.now())
  return !!row
}

export function endSession(token: string | undefined) {
  if (token) db().prepare("DELETE FROM session WHERE token_hash = ?").run(hash(token).toString("hex"))
}

// Guest-facing items. When the owner hid names, guest names are blanked in
// the query itself so they never reach the page payload (inspect element and
// API responses reveal nothing); owner/admin reads keep the real names.
export function publicItems(sofrehId: string, hideNames = false) {
  return db()
    .prepare(`SELECT id, kind, x, y, ${hideNames ? "''" : "guest"} AS guest FROM item WHERE sofreh_id = ? AND reported = 0 ORDER BY created_at`)
    .all(sofrehId)
    .map((r) => ({ ...r }) as PublicItem)
}

export function ownerItems(sofrehId: string) {
  return db()
    .prepare("SELECT id, kind, x, y, guest, message, enc, fal_id, reported, file_name AS fileName, file_size AS fileSize, audio_enc AS audioEnc FROM item WHERE sofreh_id = ? ORDER BY created_at")
    .all(sofrehId)
    .map((r) => ({ ...r }) as PublicItem & { message: string; enc: string | null; fal_id: number | null; reported: number; audioEnc: string | null })
}

// file metadata for the owner-only download route; never expose file_stored to the client
export function getItemFile(id: string) {
  return db().prepare("SELECT sofreh_id, file_name, file_stored, file_size, reported FROM item WHERE id = ?").get(id) as
    | { sofreh_id: string; file_name: string | null; file_stored: string | null; file_size: number | null; reported: number }
    | undefined
}

// audio metadata for the owner-only download route; never expose audio_stored to the client
export function getItemAudio(id: string) {
  return db().prepare("SELECT sofreh_id, audio_stored, audio_enc, reported FROM item WHERE id = ?").get(id) as
    | { sofreh_id: string; audio_stored: string | null; audio_enc: string | null; reported: number }
    | undefined
}

// Small key/value settings (admin toggles). Missing key means the default.
export function getSetting(key: string): string | null {
  const row = db().prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined
  return row?.value ?? null
}

export function setSetting(key: string, value: string) {
  db().prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value)
}

// File attach is on unless the admin turned it off (default: on).
export function fileUploadEnabled() {
  return getSetting("file_upload_enabled") !== "0"
}

// Voice notes are on unless the admin turned them off (default: on).
export function audioEnabled() {
  return getSetting("audio_enabled") !== "0"
}

// Carpet-matched page background is off unless the admin turned it on
// (default: off, the fixed background stays).
export function carpetThemeEnabled() {
  return getSetting("carpet_theme_enabled") === "1"
}

export function countItems(sofrehId: string) {
  return (db().prepare("SELECT COUNT(*) AS n FROM item WHERE sofreh_id = ?").get(sofrehId) as { n: number }).n
}

// gifts across every page of the logical sofreh, reported ones excluded
// (the same total the guest page shows)
export function countChainItems(id: string) {
  const groupId = groupIdOf(id) ?? id
  return (
    db()
      .prepare(
        "SELECT COUNT(*) AS n FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE i.reported = 0 AND (s.group_id = ? OR s.id = ?)"
      )
      .get(groupId, groupId) as { n: number }
  ).n
}

// gifts placed on one physical page, kind and position only (no guest names),
// reported ones excluded; the OG share image draws these on the board panel
export function placedItems(sofrehId: string) {
  return db()
    .prepare("SELECT kind, x, y FROM item WHERE sofreh_id = ? AND reported = 0 ORDER BY created_at")
    .all(sofrehId)
    .map((r) => ({ ...r }) as { kind: string; x: number; y: number })
}

// enc set: message is '' and only the sealed ciphertext is stored; enc null: legacy plaintext
// file fields are all nullable; the file bytes live in FILE_DIR under fileStored (random hex, no extension)
// audio fields are all nullable; the sealed audio bytes live in AUDIO_DIR under audioStored, metadata JSON in audioEnc
export function addItem(i: Omit<PublicItem, "id" | "fileName" | "fileSize"> & { sofrehId: string; message: string; enc: string | null; falId: number | null; guestHash: string; fileName?: string | null; fileStored?: string | null; fileSize?: number | null; fileType?: string | null; audioStored?: string | null; audioEnc?: string | null }) {
  const id = newId()
  db()
    .prepare("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, enc, fal_id, guest_hash, file_name, file_stored, file_size, file_type, audio_stored, audio_enc, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, i.sofrehId, i.kind, i.x, i.y, i.guest, i.message, i.enc, i.falId, i.guestHash, i.fileName ?? null, i.fileStored ?? null, i.fileSize ?? null, i.fileType ?? null, i.audioStored ?? null, i.audioEnc ?? null, Date.now())
  return id
}

export function guestItem(sofrehId: string, guestHash: string) {
  const row = db().prepare("SELECT id FROM item WHERE sofreh_id = ? AND guest_hash = ?").get(sofrehId, guestHash) as { id: string } | undefined
  return row?.id ?? null
}

// the item id if this guest already placed on ANY page of the group, else null
export function guestItemInChain(groupId: string, guestHash: string) {
  const row = db()
    .prepare("SELECT i.id FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE (s.group_id = ? OR s.id = ?) AND i.guest_hash = ? LIMIT 1")
    .get(groupId, groupId, guestHash) as { id: string } | undefined
  return row?.id ?? null
}

// the guest's own item in the chain, with its placement time (for the move window)
export function guestItemPlacedAt(groupId: string, guestHash: string) {
  const row = db()
    .prepare("SELECT i.id, i.created_at FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE (s.group_id = ? OR s.id = ?) AND i.guest_hash = ? LIMIT 1")
    .get(groupId, groupId, guestHash) as { id: string; created_at: number } | undefined
  return row ?? null
}

export type MoveResult = { ok: true; x: number; y: number; sofrehId: string } | { ok: false; reason: "missing" | "forbidden" | "expired" }

// Move one item within its 60s window, position only. The window runs from the
// original placement and never extends, even after a successful move.
export function moveItem(itemId: string, guestHash: string, x: number, y: number): MoveResult {
  const row = db().prepare("SELECT sofreh_id, guest_hash, created_at FROM item WHERE id = ?").get(itemId) as { sofreh_id: string; guest_hash: string | null; created_at: number } | undefined
  if (!row) return { ok: false, reason: "missing" }
  if (row.guest_hash !== guestHash) return { ok: false, reason: "forbidden" }
  if (Date.now() - row.created_at > MOVE_WINDOW_MS) return { ok: false, reason: "expired" }
  // dropped on an occupied spot: slide to the nearest free one (the read and
  // the update are synchronous, so no simultaneous placement slips between)
  const spot = nearestFreeSpot(x, y, publicItems(row.sofreh_id), itemId)
  db().prepare("UPDATE item SET x = ?, y = ? WHERE id = ?").run(spot.x, spot.y, itemId)
  return { ok: true, x: spot.x, y: spot.y, sofrehId: row.sofreh_id }
}

export const hashToken = (token: string) => hash(token).toString("hex")

export type ContactMessage = {
  id: string
  contact: string
  telegram: string | null
  message: string
  read: number
  created_at: number
  reply: string | null
  reply_at: number | null
  can_reply: number
}

export type SenderContactMessage = {
  id: string
  message: string
  reply: string | null
  reply_at: number | null
  created_at: number
}

export function addContact(contact: string, telegram: string | null, message: string, senderHash: string) {
  db()
    .prepare("INSERT INTO contact (id, contact, telegram, message, created_at, sender_hash) VALUES (?, ?, ?, ?, ?, ?)")
    .run(newId(), contact, telegram, message, Date.now(), senderHash)
}

export function listContacts(limit = 50, offset = 0) {
  return db()
    .prepare(
      "SELECT id, contact, telegram, message, read, created_at, reply, reply_at, sender_hash IS NOT NULL AS can_reply FROM contact ORDER BY created_at DESC LIMIT ? OFFSET ?",
    )
    .all(limit, offset)
    .map((r) => ({ ...r }) as ContactMessage)
}

export function listSenderContacts(senderHash: string, limit = 50) {
  return db()
    .prepare("SELECT id, message, reply, reply_at, created_at FROM contact WHERE sender_hash = ? ORDER BY created_at DESC LIMIT ?")
    .all(senderHash, limit)
    .map((r) => ({ ...r }) as SenderContactMessage)
}

export function setContactReply(id: string, reply: string | null) {
  const result = db()
    .prepare("UPDATE contact SET reply = ?, reply_at = ?, read = 1 WHERE id = ? AND sender_hash IS NOT NULL")
    .run(reply, reply ? Date.now() : null, id) as { changes: number }
  return result.changes > 0
}

export function setContactRead(id: string, read: boolean) {
  db().prepare("UPDATE contact SET read = ? WHERE id = ?").run(read ? 1 : 0, id)
}

export function markAllContactsRead() {
  db().prepare("UPDATE contact SET read = 1 WHERE read = 0").run()
}

// Tehran day boundaries as fixed UTC+3:30 offsets (Iran dropped DST in 2022)
const TEHRAN_OFFSET = 3.5 * 3600_000
const DAY_MS = 86400_000
const dayIndex = (t: number) => Math.floor((t + TEHRAN_OFFSET) / DAY_MS)
const dayStart = (t: number) => dayIndex(t) * DAY_MS - TEHRAN_OFFSET

// One grouped sofreh can span several physical rows ("pages"); admin counts it once
export type AdminStats = {
  sofrehs: number
  items: number
  sofrehsToday: number
  itemsToday: number
  peopleToday: number
  sofrehsWeek: number
  itemsWeek: number
  pages: number
  fullPages: number
  unread: number
  contacts: number
  avgItems: number
  maxSofrehs: number
}

export function adminStats(): AdminStats {
  const today = dayStart(Date.now())
  const week = today - 6 * DAY_MS
  const row = db()
    .prepare(
      `SELECT
        ((SELECT COUNT(DISTINCT group_id) FROM sofreh WHERE group_id IS NOT NULL) + (SELECT COUNT(*) FROM sofreh WHERE group_id IS NULL)) AS sofrehs,
        (SELECT COUNT(*) FROM item) AS items,
        ((SELECT COUNT(DISTINCT group_id) FROM sofreh WHERE page = 0 AND created_at >= ? AND group_id IS NOT NULL) + (SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at >= ? AND group_id IS NULL)) AS sofrehsToday,
        (SELECT COUNT(*) FROM item WHERE created_at >= ?) AS itemsToday,
        (SELECT COUNT(DISTINCT guest_hash) FROM item WHERE created_at >= ? AND guest_hash IS NOT NULL) AS peopleToday,
        ((SELECT COUNT(DISTINCT group_id) FROM sofreh WHERE page = 0 AND created_at >= ? AND group_id IS NOT NULL) + (SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at >= ? AND group_id IS NULL)) AS sofrehsWeek,
        (SELECT COUNT(*) FROM item WHERE created_at >= ?) AS itemsWeek,
        (SELECT COUNT(*) FROM sofreh) AS pages,
        (SELECT COUNT(*) FROM (SELECT 1 FROM sofreh WHERE page > 0 GROUP BY group_id)) AS fullPages,
        (SELECT COUNT(*) FROM contact WHERE read = 0) AS unread,
        (SELECT COUNT(*) FROM contact) AS contacts`,
    )
    .get(today, today, today, today, week, week, week) as Omit<AdminStats, "avgItems" | "maxSofrehs">
  return { ...row, avgItems: row.sofrehs ? Math.round((row.items / row.sofrehs) * 10) / 10 : 0, maxSofrehs: maxSofrehs() }
}

export type AdminDay = { day: number; sofrehs: number; items: number }

// Newest `days` days of activity, oldest first; days without data are zero-filled
export function adminActivity(days = 14): AdminDay[] {
  const first = dayIndex(Date.now()) - days + 1
  const since = first * DAY_MS - TEHRAN_OFFSET
  const count = (sql: string) =>
    db()
      .prepare(sql)
      .all(TEHRAN_OFFSET, DAY_MS, since)
      .map((r) => {
        const { d, n } = r as { d: number; n: number }
        return [d, n] as const
      })
  const items = new Map(count("SELECT CAST((created_at + ?) / ? AS INTEGER) AS d, COUNT(*) AS n FROM item WHERE created_at >= ? GROUP BY d"))
  // a logical sofreh is "created" on the day its first page was made
  const sofrehs = new Map(count("SELECT CAST((created_at + ?) / ? AS INTEGER) AS d, COUNT(*) AS n FROM sofreh WHERE page = 0 AND created_at >= ? GROUP BY d"))
  return Array.from({ length: days }, (_, i) => {
    const d = first + i
    return { day: d * DAY_MS - TEHRAN_OFFSET, sofrehs: sofrehs.get(d) ?? 0, items: items.get(d) ?? 0 }
  })
}

export type AdminSofreh = { id: string; name: string; design: string; created_at: number; items: number; pages: number; last: number; hideNames: boolean }

// One aggregate row per logical sofreh (chain), computed in a single pass.
// The correlated-subquery version of these admin lists re-scanned both tables
// per sofreh and took seconds once sofrehs numbered in the hundreds.
// "latest" is the chain's last page (highest page, then newest, then lowest
// rowid on ties, matching the old ORDER BY ... LIMIT 1 scan order).
const CHAIN_AGG = `agg AS MATERIALIZED (
    SELECT c.k, c.pages, c.first_at, c.last_page_at,
      l.id AS latest_id, l.name AS latest_name, l.design AS latest_design, l.hide_names AS latest_hide_names,
      l.created_at AS latest_created_at, l.rid AS latest_rid,
      COALESCE(g.items, 0) AS items, g.last_item, COALESCE(g.files, 0) AS files, COALESCE(g.voices, 0) AS voices,
      COALESCE(li.n, 0) AS latestItems
    FROM (SELECT COALESCE(group_id, id) AS k, COUNT(*) AS pages, MIN(created_at) AS first_at, MAX(created_at) AS last_page_at
      FROM sofreh GROUP BY k) c
    JOIN (SELECT id, name, design, hide_names, created_at, k, rid FROM (
        SELECT id, name, design, hide_names, created_at, COALESCE(group_id, id) AS k, rowid AS rid,
          ROW_NUMBER() OVER (PARTITION BY COALESCE(group_id, id) ORDER BY page DESC, created_at DESC, rowid ASC) AS rn
        FROM sofreh) WHERE rn = 1) l ON l.k = c.k
    LEFT JOIN (SELECT COALESCE(s.group_id, s.id) AS k, COUNT(*) AS items, MAX(i.created_at) AS last_item,
        SUM(i.file_stored IS NOT NULL) AS files, SUM(i.audio_enc IS NOT NULL) AS voices
      FROM item i JOIN sofreh s ON s.id = i.sofreh_id GROUP BY k) g ON g.k = c.k
    LEFT JOIN (SELECT sofreh_id, COUNT(*) AS n FROM item GROUP BY sofreh_id) li ON li.sofreh_id = l.id
  )`

// One row per logical sofreh (latest page wins), newest activity first
export function recentSofrehs(limit = 30) {
  return db()
    .prepare(
      `WITH ${CHAIN_AGG}
      SELECT latest_id AS id, latest_name AS name, latest_design AS design, first_at AS created_at, items, pages,
        MAX(COALESCE(last_item, 0), latest_created_at) AS last, latest_hide_names AS hideNames
      FROM agg
      ORDER BY last DESC, latest_rid ASC
      LIMIT ?`,
    )
    .all(limit)
    .map((r) => ({ ...(r as object), hideNames: !!(r as { hideNames: number }).hideNames }) as AdminSofreh)
}

export type AdminTopSofreh = { id: string; name: string; design: string; items: number; pages: number }

// The busiest logical sofrehs by gift count (grouped pages counted together)
export function topSofrehs(limit = 5) {
  return db()
    .prepare(
      `WITH ${CHAIN_AGG}
      SELECT latest_id AS id, latest_name AS name, latest_design AS design, items, pages, last_page_at AS last
      FROM agg
      ORDER BY items DESC, last DESC, latest_rid ASC
      LIMIT ?`,
    )
    .all(limit)
    .map((r) => ({ ...r }) as AdminTopSofreh)
}

export type AdminItem = { id: string; guest: string; kind: PublicItem["kind"]; sofreh: string; sofrehId: string; created_at: number }

export function recentItems(limit = 20, offset = 0) {
  return db()
    .prepare(
      `SELECT i.id, i.guest, i.kind, s.name AS sofreh, s.id AS sofrehId, i.created_at
      FROM item i JOIN sofreh s ON s.id = i.sofreh_id
      ORDER BY i.created_at DESC
      LIMIT ? OFFSET ?`,
    )
    .all(limit, offset)
    .map((r) => ({ ...r }) as AdminItem)
}

export function newAdminSession() {
  const token = randomBytes(32).toString("base64url")
  db().prepare("DELETE FROM admin_session WHERE expires_at < ?").run(Date.now())
  // rotate: a fresh admin login invalidates every earlier admin session
  db().prepare("DELETE FROM admin_session").run()
  db().prepare("INSERT INTO admin_session (token_hash, expires_at) VALUES (?, ?)")
    .run(hash(token).toString("hex"), Date.now() + ADMIN_SESSION_MS)
  return token
}

export function hasAdminSession(token: string | undefined) {
  if (!token || token.length > 100) return false
  return !!db().prepare("SELECT 1 FROM admin_session WHERE token_hash = ? AND expires_at > ?").get(hash(token).toString("hex"), Date.now())
}

export function endAdminSession(token: string | undefined) {
  if (token) db().prepare("DELETE FROM admin_session WHERE token_hash = ?").run(hash(token).toString("hex"))
}

// ── Analytics ──────────────────────────────────────────────

export type ItemKindCount = { kind: string; label: string; n: number }

export function itemTypeDistribution(): ItemKindCount[] {
  return db()
    .prepare("SELECT kind, COUNT(*) AS n FROM item GROUP BY kind ORDER BY n DESC")
    .all()
    .map((r) => {
      const { kind, n } = r as { kind: string; n: number }
      return { kind, label: (ITEMS as Record<string, string>)[kind] ?? kind, n }
    })
}

export type DesignCount = { design: string; label: string; n: number }

export function designDistribution(): DesignCount[] {
  return db()
    .prepare("SELECT design, COUNT(*) AS n FROM sofreh WHERE page = 0 GROUP BY design ORDER BY n DESC")
    .all()
    .map((r) => {
      const { design, n } = r as { design: string; n: number }
      return { design, label: CARPETS[design as CarpetKey] ?? design, n }
    })
}

export type ReferralStats = {
  total: number
  referred: number
  direct: number
  top: { id: string; name: string; n: number }[]
}

// Where new sofrehs come from: created from another sofreh's page
// (referrer_id set) vs direct/unknown. Page-0 rows are the logical
// sofrehs; the referrer name comes from its chain's page 0.
export function referralStats(limit = 5): ReferralStats {
  const counts = db()
    .prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(referrer_id IS NOT NULL), 0) AS referred
      FROM sofreh WHERE page = 0`,
    )
    .get() as { total: number; referred: number }
  const top = db()
    .prepare(
      `SELECT s.referrer_id AS id, COALESCE(r.name, '') AS name, COUNT(*) AS n
      FROM sofreh s
      LEFT JOIN sofreh r ON r.id = s.referrer_id AND r.page = 0
      WHERE s.page = 0 AND s.referrer_id IS NOT NULL
      GROUP BY s.referrer_id
      ORDER BY n DESC, MAX(s.created_at) DESC
      LIMIT ?`,
    )
    .all(limit)
    .map((r) => ({ ...r }) as { id: string; name: string; n: number })
  return { total: counts.total, referred: counts.referred, direct: counts.total - counts.referred, top }
}

export type ReferralNode = {
  id: string
  name: string
  design: string
  createdAt: number
  referrerId: string | null
  gifts: number
}

// Every logical sofreh with its referral edge and chain-wide gift count,
// for the admin referral graph. One query; names/dates/counts only, never
// message text.
export function referralGraph(): ReferralNode[] {
  return db()
    .prepare(
      `SELECT s.id, s.name, s.design, s.created_at AS createdAt, s.referrer_id AS referrerId,
        COUNT(i.id) AS gifts
      FROM sofreh s
      LEFT JOIN sofreh p ON p.group_id = s.id
      LEFT JOIN item i ON i.sofreh_id = p.id AND i.reported = 0
      WHERE s.page = 0
      GROUP BY s.id
      ORDER BY s.created_at`,
    )
    .all()
    .map((r) => ({ ...r }) as ReferralNode)
}

export type HourlyCount = { hour: number; n: number }
export type HourlyScope = "today" | "yesterday" | "week" | "all"
export type HourlyData = { hours: HourlyCount[]; top5: HourlyCount[]; total: number }

// Tehran day bounds (UTC+3:30): [from, to) in epoch ms, null means open-ended
function hourScopeBounds(scope: HourlyScope, now = Date.now()): { from: number | null; to: number | null } {
  const day = 86_400_000
  const todayStart = Math.floor((now + 12_600_000) / day) * day - 12_600_000
  if (scope === "today") return { from: todayStart, to: null }
  if (scope === "yesterday") return { from: todayStart - day, to: todayStart }
  if (scope === "week") return { from: todayStart - 6 * day, to: null }
  return { from: null, to: null }
}

const HOUR_SQL = "CAST(((created_at + 12600000) % 86400000) / 3600000 AS INTEGER)"

export function hourlyActivity(scope: HourlyScope = "all"): HourlyData {
  const { from, to } = hourScopeBounds(scope)
  const where: string[] = []
  const params: number[] = []
  if (from !== null) {
    where.push("created_at >= ?")
    params.push(from)
  }
  if (to !== null) {
    where.push("created_at < ?")
    params.push(to)
  }
  const clause = where.length ? "WHERE " + where.join(" AND ") : ""
  const rows = db()
    .prepare(`SELECT ${HOUR_SQL} AS hour, COUNT(*) AS n FROM item ${clause} GROUP BY hour ORDER BY hour`)
    .all(...params)
    .map((r) => ({ ...r }) as HourlyCount)
  const map = new Map(rows.map((r) => [r.hour, r.n]))
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, n: map.get(h) ?? 0 }))
  const total = hours.reduce((s, d) => s + d.n, 0)
  // busiest hours first; ties go to the earlier hour
  const top5 = hours
    .filter((d) => d.n > 0)
    .sort((a, b) => b.n - a.n || a.hour - b.hour)
    .slice(0, 5)
  return { hours, top5, total }
}

// Items placed in one hour of the day, within a scope; newest first
export function hourItems(scope: HourlyScope, hour: number, limit = 20, offset = 0): { total: number; rows: AdminItem[] } {
  const { from, to } = hourScopeBounds(scope)
  const where = [`CAST(((i.created_at + 12600000) % 86400000) / 3600000 AS INTEGER) = ?`]
  const params: number[] = [hour]
  if (from !== null) {
    where.push("i.created_at >= ?")
    params.push(from)
  }
  if (to !== null) {
    where.push("i.created_at < ?")
    params.push(to)
  }
  const clause = "WHERE " + where.join(" AND ")
  const total = (db().prepare(`SELECT COUNT(*) AS n FROM item i ${clause}`).get(...params) as { n: number }).n
  const rows = db()
    .prepare(
      `SELECT i.id, i.guest, i.kind, s.name AS sofreh, s.id AS sofrehId, i.created_at
      FROM item i JOIN sofreh s ON s.id = i.sofreh_id ${clause}
      ORDER BY i.created_at DESC
      LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset)
    .map((r) => ({ ...r }) as AdminItem)
  return { total, rows }
}

export function totalGuests() {
  return (db().prepare("SELECT COUNT(DISTINCT guest_hash) AS n FROM item WHERE guest_hash IS NOT NULL").get() as { n: number }).n
}

// ── Admin extras ───────────────────────────────────────────

// Page-0 rows stand for one logical sofreh each, so counts over them count
// logical sofrehs even when some group_id values are still NULL.
export type AdminExtraStats = {
  emptySofrehs: number
  legacySofrehs: number
  e2eSofrehs: number
  guestsToday: number
  sofrehsYesterday: number
  itemsYesterday: number
  sofrehsWithFiles: number
}

export function adminExtraStats(): AdminExtraStats {
  const today = dayStart(Date.now())
  const yesterday = today - DAY_MS
  const row = db()
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM sofreh s WHERE s.page = 0 AND COALESCE(s.group_id, s.id) NOT IN (
          SELECT COALESCE(x.group_id, x.id) FROM item i JOIN sofreh x ON x.id = i.sofreh_id
        )) AS emptySofrehs,
        (SELECT COUNT(*) FROM sofreh WHERE page = 0 AND pub_key IS NULL) AS legacySofrehs,
        (SELECT COUNT(*) FROM sofreh WHERE page = 0 AND pub_key IS NOT NULL) AS e2eSofrehs,
        (SELECT COUNT(DISTINCT guest_hash) FROM item WHERE created_at >= ? AND guest_hash IS NOT NULL) AS guestsToday,
        (SELECT COUNT(*) FROM sofreh WHERE page = 0 AND created_at >= ? AND created_at < ?) AS sofrehsYesterday,
        (SELECT COUNT(*) FROM item WHERE created_at >= ? AND created_at < ?) AS itemsYesterday,
        (SELECT COUNT(DISTINCT COALESCE(s.group_id, s.id)) FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE i.file_stored IS NOT NULL) AS sofrehsWithFiles`,
    )
    .get(today, yesterday, today, yesterday, today) as AdminExtraStats
  return { ...row }
}

// Light counts for the admin layout (nav badges + footer totals) and the
// pages that only need one number. The layout renders on every admin
// navigation and every nav-link prefetch, so it must not run the full
// adminStats/adminExtraStats aggregates.
export type AdminCounts = { sofrehs: number; items: number; unread: number; contacts: number }

export function adminCounts(): AdminCounts {
  return db()
    .prepare(
      `SELECT
        ((SELECT COUNT(DISTINCT group_id) FROM sofreh WHERE group_id IS NOT NULL) + (SELECT COUNT(*) FROM sofreh WHERE group_id IS NULL)) AS sofrehs,
        (SELECT COUNT(*) FROM item) AS items,
        (SELECT COUNT(*) FROM contact WHERE read = 0) AS unread,
        (SELECT COUNT(*) FROM contact) AS contacts`,
    )
    .get() as AdminCounts
}

// ── Storage stats (admin summary) ──────────────────────────

// Count + size of the stored bytes per kind. S3 is the source of truth when
// configured: the mirror deletes local copies after copying, so a local scan
// reads near-zero in production. Count and bytes come from the same listing,
// so they always agree with each other; they can differ slightly from DB row
// counts (orphaned objects, or uploads the mirror has not copied yet).
// Falls back to scanning the local dirs when S3 is unconfigured or a listing
// fails. Cached for a minute; concurrent callers share one in-flight fetch.
export type StorageStats = {
  photos: S3PrefixStats
  audio: S3PrefixStats
  files: S3PrefixStats
  source: "s3" | "local"
}

let storageCache: { at: number; stats: StorageStats } | undefined
let storageInflight: Promise<StorageStats> | undefined

function dirStats(dir: string): S3PrefixStats {
  let count = 0
  let bytes = 0
  try {
    for (const f of readdirSync(dir)) {
      const st = statSync(join(dir, f))
      if (st.isFile()) {
        count++
        bytes += st.size
      }
    }
  } catch {}
  return { count, bytes }
}

async function fetchStorageStats(): Promise<StorageStats> {
  if (s3Enabled()) {
    const [photos, audio, files] = await Promise.all([listS3Prefix("uploads/"), listS3Prefix("audio/"), listS3Prefix("files/")])
    if (photos && audio && files) return { photos, audio, files, source: "s3" }
  }
  return { photos: dirStats(UPLOAD_DIR), audio: dirStats(AUDIO_DIR), files: dirStats(FILE_DIR), source: "local" }
}

export function storageStats(): Promise<StorageStats> {
  const fresh = storageCache && Date.now() - storageCache.at < 60_000
  if (!fresh && !storageInflight) {
    storageInflight = fetchStorageStats()
      .then((stats) => {
        storageCache = { at: Date.now(), stats }
        return stats
      })
      .finally(() => {
        storageInflight = undefined
      })
    // a failed background refresh must not surface as an unhandled rejection;
    // the next call retries because the cache stays stale
    storageInflight.catch(() => {})
  }
  // Stale-while-revalidate: once we have numbers, never block the summary
  // page on an S3 listing again; refresh in the background instead. Only
  // the first call after boot waits.
  if (storageCache) return Promise.resolve(storageCache.stats)
  return storageInflight!
}

export type TopGuest = { guest: string; n: number; last: number }

// Busiest guests by placed items (guest names are plaintext, fine for admin)
export function topGuests(limit = 5) {
  return db()
    .prepare(
      `SELECT MAX(guest) AS guest, COUNT(*) AS n, MAX(created_at) AS last
      FROM item WHERE guest_hash IS NOT NULL GROUP BY guest_hash
      ORDER BY n DESC, last DESC LIMIT ?`,
    )
    .all(limit)
    .map((r) => ({ ...r }) as TopGuest)
}

export type SofrehFilter = "all" | "empty" | "full" | "multi" | "files" | "voice" | "upload"

const FILTER_SQL: Record<SofrehFilter, string> = {
  all: "1 = 1",
  empty: "g.items = 0",
  full: "g.latestItems >= " + MAX_ITEMS,
  multi: "g.pages > 1",
  files: "g.files > 0",
  voice: "g.voices > 0",
  upload: "g.design = 'upload'",
}

// Server-side search across ALL logical sofrehs: name match plus a filter.
// Page 0 stands for the group (name/design/last base), id points at the
// latest page. The total rides along via COUNT(*) OVER () so the aggregate
// runs once; an empty page falls back to a count-only query.
export function searchSofrehs(q: string, filter: SofrehFilter, limit = 30, offset = 0) {
  const pattern = "%" + q.replace(/[%_\\]/g, (c) => "\\" + c) + "%"
  const inner = `WITH ${CHAIN_AGG}
      SELECT a.latest_id AS id, s.name, s.design, a.first_at AS created_at, a.items, a.pages,
        MAX(COALESCE(a.last_item, 0), s.created_at) AS last, a.latestItems, a.files, a.voices, s.rowid AS rid, a.latest_hide_names AS hideNames
      FROM sofreh s
      JOIN agg a ON a.k = COALESCE(s.group_id, s.id)
      WHERE s.page = 0`
  const where = `WHERE g.name LIKE ? ESCAPE '\\' AND ${FILTER_SQL[filter]}`
  const found = db()
    .prepare(
      `SELECT g.id, g.name, g.design, g.created_at, g.items, g.pages, g.last, g.hideNames, COUNT(*) OVER () AS total
    FROM (${inner}) g
    ${where}
    ORDER BY g.last DESC, g.rid ASC
    LIMIT ? OFFSET ?`,
    )
    .all(pattern, limit, offset)
    .map((r) => ({ ...(r as object), hideNames: !!(r as { hideNames: number }).hideNames }) as AdminSofreh & { total: number })
  if (found.length) return { total: found[0].total, rows: found.map(({ total, ...r }) => r) }
  const total = (
    db()
      .prepare(
        `SELECT COUNT(*) AS n
    FROM (
      WITH ${CHAIN_AGG}
      SELECT s.name, s.design, a.items, a.pages, a.latestItems, a.files, a.voices
      FROM sofreh s
      JOIN agg a ON a.k = COALESCE(s.group_id, s.id)
      WHERE s.page = 0
    ) g
    ${where}`,
      )
      .get(pattern) as { n: number }
  ).n
  return { total, rows: [] as AdminSofreh[] }
}

// Guest list for one logical sofreh, admin only: who placed what and when,
// chain-wide across pages. Message text is never selected (E2E; the admin
// never sees it) - names, kinds, dates and voice/file presence only. The
// owner hiding names on the guest page does not affect this view.
export type AdminGuest = { id: string; guest: string; kind: PublicItem["kind"]; page: number; created_at: number; voice: boolean; file: boolean; reported: boolean }

export function adminSofrehGuests(id: string, limit = 500) {
  const groupId = groupIdOf(id) ?? id
  const rows = db()
    .prepare(
      `SELECT i.id, i.guest, i.kind, s.page, i.created_at,
        (i.audio_enc IS NOT NULL) AS voice, (i.file_stored IS NOT NULL) AS file, i.reported
      FROM item i JOIN sofreh s ON s.id = i.sofreh_id
      WHERE s.group_id = ? OR s.id = ?
      ORDER BY i.created_at DESC
      LIMIT ?`,
    )
    .all(groupId, groupId, limit)
    .map((r) => {
      const row = r as { voice: number; file: number; reported: number }
      return { ...(r as object), voice: !!row.voice, file: !!row.file, reported: !!row.reported } as AdminGuest
    })
  const total = (
    db()
      .prepare("SELECT COUNT(*) AS n FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE s.group_id = ? OR s.id = ?")
      .get(groupId, groupId) as { n: number }
  ).n
  return { total, rows }
}
