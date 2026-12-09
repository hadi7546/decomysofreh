import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

import { DATA_DIR, HIDDEN } from "@/lib/config"
import type { PublicItem, Sofreh } from "@/lib/catalog"

export const UPLOAD_DIR = join(/*turbopackIgnore: true*/ DATA_DIR, "uploads")

let conn: DatabaseSync | undefined
function db() {
  if (conn) return conn
  mkdirSync(UPLOAD_DIR, { recursive: true })
  conn = new DatabaseSync(join(/*turbopackIgnore: true*/ DATA_DIR, "sofreh.db"))
  conn.exec(`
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
  `)
  // E2E columns (added later; ALTER fails harmlessly once they exist)
  for (const col of ["sofreh ADD COLUMN kdf_salt TEXT", "sofreh ADD COLUMN pub_key TEXT", "sofreh ADD COLUMN wrapped_key TEXT", "item ADD COLUMN enc TEXT"]) {
    try {
      conn.exec("ALTER TABLE " + col)
    } catch {}
  }
  return conn
}

export const newId = () => randomBytes(12).toString("base64url")
const hash = (token: string) => createHash("sha256").update(token).digest()

const SESSION_MS = 30 * 24 * 60 * 60_000

export type Keys = { kdfSalt: string; authKey: string; pubKey: string; wrappedKey: string }

// The server only ever sees authKey (derived in the browser), never the password or the private key
export function createSofreh(name: string, design: string, image: string | null, k: Keys) {
  const id = newId()
  const salt = randomBytes(16)
  db()
    .prepare("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, kdf_salt, pub_key, wrapped_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, salt.toString("hex"), scryptSync(k.authKey, salt, 32).toString("hex"), name, design, image, Date.now(), k.kdfSalt, k.pubKey, k.wrappedKey)
  return id
}

export function ownerKeys(id: string) {
  if (HIDDEN.has(id)) return undefined
  const row = db().prepare("SELECT kdf_salt, wrapped_key FROM sofreh WHERE id = ?").get(id) as { kdf_salt: string | null; wrapped_key: string | null } | undefined
  return row && { kdfSalt: row.kdf_salt, wrappedKey: row.wrapped_key }
}

// Legacy sofreh: password was just verified. Seal every plaintext message to the new key and wipe the plaintext.
export async function migrateSofreh(id: string, k: Keys, sealText: (text: string) => Promise<string>) {
  const salt = randomBytes(16)
  const plain = () => db().prepare("SELECT id, message FROM item WHERE sofreh_id = ? AND enc IS NULL").all(id) as { id: string; message: string }[]
  const apply = async (rows: { id: string; message: string }[], withKeys: boolean) => {
    const sealed = await Promise.all(rows.map(async (r) => [r.id, await sealText(r.message)] as const))
    const d = db()
    d.exec("BEGIN IMMEDIATE")
    try {
      if (withKeys)
        d.prepare("UPDATE sofreh SET owner_salt = ?, owner_hash = ?, kdf_salt = ?, pub_key = ?, wrapped_key = ? WHERE id = ?").run(
          salt.toString("hex"),
          scryptSync(k.authKey, salt, 32).toString("hex"),
          k.kdfSalt,
          k.pubKey,
          k.wrappedKey,
          id,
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
  const row = db().prepare("SELECT id, name, design, image, pub_key AS pubKey FROM sofreh WHERE id = ?").get(id)
  return row && ({ ...row } as Sofreh)
}

// secret is the raw password for legacy sofrehs, authKey for E2E ones
export function checkPassword(id: string, password: string) {
  if (HIDDEN.has(id)) return false
  const row = db().prepare("SELECT owner_salt, owner_hash FROM sofreh WHERE id = ?").get(id) as { owner_salt: string; owner_hash: string } | undefined
  // unknown sofreh still pays for a scrypt so timing does not reveal which ids exist
  const salt = Buffer.from(row?.owner_salt ?? "00".repeat(16), "hex")
  const hash = scryptSync(password, salt, 32)
  return !!row && timingSafeEqual(hash, Buffer.from(row.owner_hash, "hex"))
}

export function newSession(sofrehId: string) {
  const token = randomBytes(32).toString("base64url")
  db().prepare("DELETE FROM session WHERE expires_at < ?").run(Date.now())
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

export function publicItems(sofrehId: string) {
  return db()
    .prepare("SELECT id, kind, x, y, guest FROM item WHERE sofreh_id = ? AND reported = 0 ORDER BY created_at")
    .all(sofrehId)
    .map((r) => ({ ...r }) as PublicItem)
}

export function ownerItems(sofrehId: string) {
  return db()
    .prepare("SELECT id, kind, x, y, guest, message, enc, fal_id, reported FROM item WHERE sofreh_id = ? ORDER BY created_at")
    .all(sofrehId)
    .map((r) => ({ ...r }) as PublicItem & { message: string; enc: string | null; fal_id: number | null; reported: number })
}

export function countItems(sofrehId: string) {
  return (db().prepare("SELECT COUNT(*) AS n FROM item WHERE sofreh_id = ?").get(sofrehId) as { n: number }).n
}

// enc set: message is '' and only the sealed ciphertext is stored; enc null: legacy plaintext
export function addItem(i: Omit<PublicItem, "id"> & { sofrehId: string; message: string; enc: string | null; falId: number | null; guestHash: string }) {
  const id = newId()
  db()
    .prepare("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, enc, fal_id, guest_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, i.sofrehId, i.kind, i.x, i.y, i.guest, i.message, i.enc, i.falId, i.guestHash, Date.now())
  return id
}

export function guestItem(sofrehId: string, guestHash: string) {
  const row = db().prepare("SELECT id FROM item WHERE sofreh_id = ? AND guest_hash = ?").get(sofrehId, guestHash) as { id: string } | undefined
  return row?.id ?? null
}

export const hashToken = (token: string) => hash(token).toString("hex")

export type ContactMessage = { id: string; contact: string; message: string; read: number; created_at: number }

export function addContact(contact: string, message: string) {
  db().prepare("INSERT INTO contact (id, contact, message, created_at) VALUES (?, ?, ?, ?)").run(newId(), contact, message, Date.now())
}

export function listContacts() {
  return db().prepare("SELECT id, contact, message, read, created_at FROM contact ORDER BY created_at DESC LIMIT 500").all().map((r) => ({ ...r }) as ContactMessage)
}

export function setContactRead(id: string, read: boolean) {
  db().prepare("UPDATE contact SET read = ? WHERE id = ?").run(read ? 1 : 0, id)
}

export function adminStats() {
  // start of today, Tehran time (UTC+3:30)
  const off = 3.5 * 3600_000
  const dayStart = Math.floor((Date.now() + off) / 86400_000) * 86400_000 - off
  const n = (sql: string, ...a: number[]) => (db().prepare(sql).get(...a) as { n: number }).n
  return {
    sofrehs: n("SELECT COUNT(*) AS n FROM sofreh"),
    items: n("SELECT COUNT(*) AS n FROM item"),
    sofrehsToday: n("SELECT COUNT(*) AS n FROM sofreh WHERE created_at >= ?", dayStart),
    itemsToday: n("SELECT COUNT(*) AS n FROM item WHERE created_at >= ?", dayStart),
    unread: n("SELECT COUNT(*) AS n FROM contact WHERE read = 0"),
  }
}

export function recentSofrehs(limit = 20) {
  return db()
    .prepare("SELECT s.id, s.name, s.design, s.created_at, (SELECT COUNT(*) FROM item i WHERE i.sofreh_id = s.id) AS items FROM sofreh s ORDER BY s.created_at DESC LIMIT ?")
    .all(limit)
    .map((r) => ({ ...r }) as { id: string; name: string; design: string; created_at: number; items: number })
}

export function newAdminSession() {
  const token = randomBytes(32).toString("base64url")
  db().prepare("DELETE FROM admin_session WHERE expires_at < ?").run(Date.now())
  db().prepare("INSERT INTO admin_session (token_hash, expires_at) VALUES (?, ?)")
    .run(hash(token).toString("hex"), Date.now() + SESSION_MS)
  return token
}

export function hasAdminSession(token: string | undefined) {
  if (!token || token.length > 100) return false
  return !!db().prepare("SELECT 1 FROM admin_session WHERE token_hash = ? AND expires_at > ?").get(hash(token).toString("hex"), Date.now())
}

export function endAdminSession(token: string | undefined) {
  if (token) db().prepare("DELETE FROM admin_session WHERE token_hash = ?").run(hash(token).toString("hex"))
}
