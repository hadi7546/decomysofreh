// Seed a temp DATA_DIR with production-shaped data for parity tests/bench.
// Usage: node seed.mjs <dataDir> [sofrehs=1700] [itemsPerSofreh~4]
// Creates sofreh.db with the CURRENT Node schema (d7c2af1) so both the Node
// app and yalda-go can open copies of it. Prints JSON with sample ids.
import { DatabaseSync } from "node:sqlite"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { randomBytes, createHash } from "node:crypto"

const dir = process.argv[2]
if (!dir) { console.error("usage: node seed.mjs <dataDir>"); process.exit(1) }
const N = Number(process.argv[3] ?? 1700)
mkdirSync(join(dir, "uploads"), { recursive: true })
mkdirSync(join(dir, "files"), { recursive: true })
mkdirSync(join(dir, "audio"), { recursive: true })
const db = new DatabaseSync(join(dir, "sofreh.db"))
db.exec(`
  PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;
  CREATE TABLE IF NOT EXISTS sofreh (id TEXT PRIMARY KEY, owner_salt TEXT NOT NULL,
    owner_hash TEXT NOT NULL, name TEXT NOT NULL, design TEXT NOT NULL, image TEXT,
    created_at INTEGER NOT NULL, kdf_salt TEXT, pub_key TEXT, wrapped_key TEXT,
    group_id TEXT, page INTEGER NOT NULL DEFAULT 0, referrer_id TEXT,
    hide_names INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS item (id TEXT PRIMARY KEY,
    sofreh_id TEXT NOT NULL REFERENCES sofreh(id), kind TEXT NOT NULL,
    x REAL NOT NULL, y REAL NOT NULL, guest TEXT NOT NULL, message TEXT NOT NULL,
    fal_id INTEGER, reported INTEGER NOT NULL DEFAULT 0, guest_hash TEXT,
    created_at INTEGER NOT NULL, enc TEXT, file_name TEXT, file_stored TEXT,
    file_size INTEGER, file_type TEXT, audio_stored TEXT, audio_enc TEXT);
  CREATE UNIQUE INDEX IF NOT EXISTS item_guest ON item (sofreh_id, guest_hash);
  CREATE INDEX IF NOT EXISTS item_sofreh ON item (sofreh_id, created_at);
  CREATE INDEX IF NOT EXISTS item_created ON item (created_at);
  CREATE TABLE IF NOT EXISTS session (token_hash TEXT PRIMARY KEY,
    sofreh_id TEXT NOT NULL REFERENCES sofreh(id), expires_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS admin_session (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS contact (id TEXT PRIMARY KEY, contact TEXT NOT NULL,
    message TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
    reply TEXT, reply_at INTEGER, sender_hash TEXT, telegram TEXT);
  CREATE INDEX IF NOT EXISTS contact_sender ON contact (sender_hash, created_at);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS sofreh_referrer ON sofreh (referrer_id);
  CREATE INDEX IF NOT EXISTS sofreh_group ON sofreh (group_id);
`)
const designs = ["toranj", "kashan", "qashqai", "termeh", "gelim", "lori", "balochi", "golvani"]
const kinds = ["watermelon", "pomegranate", "ajil", "persimmon", "candle", "tea", "divan", "shirini", "basloogh", "masghati", "pumpkin", "termeh"]
const hex = (n) => randomBytes(n).toString("hex")
const now = Date.now()
const insS = db.prepare(`INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image,
  created_at, kdf_salt, pub_key, wrapped_key, group_id, page, referrer_id, hide_names)
  VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`)
const insI = db.prepare(`INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, fal_id,
  reported, guest_hash, created_at, enc, audio_enc) VALUES (?, ?, ?, ?, ?, ?, '', NULL, 0, ?, ?, ?, ?)`)
const enc = JSON.stringify({ epk: "A".repeat(87), iv: "A".repeat(16), ct: "A".repeat(64) })
const audioEnc = JSON.stringify({ epk: "A".repeat(87), iv: "A".repeat(16), mime: "audio/webm" })
const ids = []
let items = 0, pages = 0
db.exec("BEGIN")
for (let i = 0; i < N; i++) {
  const id = hex(12); ids.push(id)
  const created = now - Math.floor(Math.random() * 6 * 86400_000)
  const referrer = i > 10 && Math.random() < 0.4 ? ids[Math.floor(Math.random() * i)] : null
  insS.run(id, hex(16), hex(32), "صاحب سفره " + i, designs[i % 8], created,
    "A".repeat(22), "{}", "{}", id, 0, referrer, i % 17 === 0 ? 1 : 0)
  pages++
  // ~4 items avg; every 50th sofreh is full (35) + continuation page
  const full = i % 50 === 0
  const count = full ? 35 : Math.floor(Math.random() * 9)
  for (let j = 0; j < count; j++) {
    insI.run(hex(12), id, kinds[j % 12], 0.05 + Math.random() * 0.9, 0.05 + Math.random() * 0.9,
      "مهمون " + j, createHash("sha256").update(id + j).digest("hex"),
      created + j * 60_000, enc, j % 9 === 0 ? audioEnc : null)
    items++
  }
  if (full) {
    const cid = hex(12)
    insS.run(cid, hex(16), hex(32), "صاحب سفره " + i, designs[i % 8], created + 3600_000,
      "A".repeat(22), "{}", "{}", id, 1, null, 0)
    pages++
    for (let j = 0; j < 3; j++) {
      insI.run(hex(12), cid, kinds[j % 12], 0.2 + j * 0.2, 0.3, "مهمون صفحه دو " + j,
        createHash("sha256").update(cid + j).digest("hex"), created + 3700_000 + j, enc, null)
      items++
    }
  }
}
const insC = db.prepare(`INSERT INTO contact (id, contact, message, read, created_at, sender_hash, telegram)
  VALUES (?, '', ?, ?, ?, ?, ?)`)
for (let i = 0; i < 120; i++)
  insC.run(hex(12), "پیام پشتیبانی " + i, i % 3 === 0 ? 1 : 0, now - i * 3600_000,
    createHash("sha256").update("sender" + i).digest("hex"), i % 2 ? "user_" + i : null)
db.exec("COMMIT")
console.log(JSON.stringify({ sofrehs: N, pages, items, sampleId: ids[100], fullId: ids[0], hiddenNamesId: ids[17] }))
