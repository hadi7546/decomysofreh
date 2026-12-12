// Equivalence + timing tests for the admin aggregate queries in src/lib/db.ts
// (recentSofrehs, topSofrehs, searchSofrehs, adminExtraStats.emptySofrehs).
// The OLD correlated-subquery SQL is kept verbatim here; the NEW single-pass
// SQL must return byte-identical rows in identical order, ties included.
// Also times old vs new at production scale (~1,000 sofreh rows, ~3,500 items)
// and audits neighbouring queries for the same quadratic pattern.
// Run: node scripts/admin-query-test.mjs
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

let passed = 0
const t = (name, fn) => {
  fn()
  passed++
  console.log("ok -", name)
}

const SCHEMA = `
CREATE TABLE sofreh (id TEXT PRIMARY KEY, owner_salt TEXT NOT NULL, owner_hash TEXT NOT NULL, name TEXT NOT NULL, design TEXT NOT NULL, image TEXT, created_at INTEGER NOT NULL, kdf_salt TEXT, pub_key TEXT, wrapped_key TEXT, group_id TEXT, page INTEGER NOT NULL DEFAULT 0);
CREATE TABLE item (id TEXT PRIMARY KEY, sofreh_id TEXT NOT NULL REFERENCES sofreh(id), kind TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, guest TEXT NOT NULL, message TEXT NOT NULL, fal_id INTEGER, reported INTEGER NOT NULL DEFAULT 0, guest_hash TEXT, created_at INTEGER NOT NULL, enc TEXT, file_name TEXT, file_stored TEXT, file_size INTEGER, file_type TEXT, audio_stored TEXT, audio_enc TEXT);
CREATE UNIQUE INDEX item_guest ON item (sofreh_id, guest_hash);
CREATE INDEX item_sofreh ON item (sofreh_id, created_at);
CREATE TABLE session (token_hash TEXT PRIMARY KEY, sofreh_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE contact (id TEXT PRIMARY KEY, contact TEXT NOT NULL, message TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, reply TEXT, reply_at INTEGER, sender_hash TEXT);
CREATE TABLE admin_session (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`

function seedEdge(db) {
  const S = db.prepare("INSERT INTO sofreh (id,owner_salt,owner_hash,name,design,created_at,pub_key,group_id,page) VALUES (?,?,?,?,?,?,?,?,?)")
  const I = db.prepare("INSERT INTO item (id,sofreh_id,kind,x,y,guest,message,reported,guest_hash,created_at,file_stored,audio_enc) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
  let n = 0
  const sof = (id, name, created, group, page, pub = "k", design = "toranj") => S.run(id, "s", "h", name, design, created, pub, group, page)
  const item = (sofreh, created, opts = {}) => I.run("i" + n++, sofreh, "pomegranate", 0.5, 0.5, "g" + n, "", opts.reported ?? 0, "gh" + n, created, opts.file ?? null, opts.voice ?? null)
  // A: 3 pages + latest-page tie (same page, same created_at, different name)
  sof("a0", "A", 1000, "a0", 0); sof("a1", "A", 2000, "a0", 1); sof("a2", "A-late", 3000, "a0", 2); sof("a2b", "A-late-b", 3000, "a0", 2)
  item("a0", 5000); item("a1", 6000); item("a2", 7000)
  // B: single, empty
  sof("b0", "B", 4000, "b0", 0)
  // C: NULL group_id, legacy (pub_key NULL); last ties with A
  sof("c0", "C", 1500, null, 0, null); item("c0", 7000)
  // D: page 0 created after page 1; item count ties with A; has a file
  sof("d0", "D", 9000, "d0", 0); sof("d1", "D", 8000, "d0", 1)
  item("d0", 1000); item("d1", 2000); item("d1", 3000, { file: "f1" })
  // E: orphan chain, no page 0 row
  sof("e1", "E", 2500, "e0", 1); item("e1", 9500)
  // F: reported-only items
  sof("f0", "F", 1200, "f0", 0); item("f0", 1100, { reported: 1 })
  // G: Persian name, last ties at 7000
  sof("g0", "گل", 1300, "g0", 0); item("g0", 7000)
  // H: LIKE metacharacters in the name
  sof("h0", "100%_\\x", 1400, "h0", 0)
  // I: full latest page (35 items) for the "full" filter
  sof("i0", "I", 1600, "i0", 0); sof("i1", "I", 1700, "i0", 1)
  for (let k = 0; k < 35; k++) item("i1", 2000 + k)
  item("i0", 1800)
  // J: two page-0 rows in one chain (should not happen in prod; old search emits both)
  sof("j0", "J", 1900, "j0", 0); sof("j0b", "J", 1950, "j0", 0); item("j0b", 2100)
  // K: empty multi-page chain
  sof("k0", "K", 2200, "k0", 0); sof("k1", "K", 2300, "k0", 1)
  // L: custom-photo chain, voice note only on the continuation page
  sof("l0", "L", 2400, "l0", 0, "k", "upload"); sof("l1", "L", 2450, "l0", 1, "k", "upload")
  item("l0", 7100); item("l1", 7200, { voice: "{\"epk\":1}" })
  // M: custom-photo, empty, no voice
  sof("m0", "M", 2500, "m0", 0, "k", "upload")
  // N: carpet design with a voice note on page 0
  sof("n0", "N", 2600, "n0", 0); item("n0", 7300, { voice: "{\"epk\":2}" })
  // O: custom-photo Persian name, no voice (query + upload composition)
  sof("o0", "گل عکس", 2700, "o0", 0, "k", "upload"); item("o0", 7400)
}

// ~1,000 sofreh rows / ~3,500 items with quantized timestamps to force ties
function seedBulk(db) {
  const S = db.prepare("INSERT INTO sofreh (id,owner_salt,owner_hash,name,design,created_at,pub_key,group_id,page) VALUES (?,?,?,?,?,?,?,?,?)")
  const I = db.prepare("INSERT INTO item (id,sofreh_id,kind,x,y,guest,message,reported,guest_hash,created_at,file_stored,audio_enc) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
  let rng = 42
  const rnd = () => (rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648
  const base = 1765000000000
  let items = 0
  db.exec("BEGIN")
  for (let c = 0; c < 850; c++) {
    const pages = c % 17 === 0 ? 3 : c % 6 === 0 ? 2 : 1
    const created = base + Math.floor(rnd() * 200) * 3600000
    const name = (c % 5 === 0 ? "گل " : "sofreh ") + c
    for (let p = 0; p < pages; p++) {
      const id = `s${c}p${p}`
      S.run(id, "s", "h", name, c % 7 === 0 ? "upload" : "kashan", created + p * 3600000, c % 11 === 0 ? null : "k", `s${c}p0`, p)
      const gifts = p === pages - 1 ? Math.floor(rnd() * 6) : 35
      for (let g = 0; g < gifts; g++) {
        I.run("bi" + items, id, "watermelon", 0.5, 0.5, "guest" + (items % 900), "", items % 97 === 0 ? 1 : 0, "bgh" + items, created + Math.floor(rnd() * 100) * 3600000, items % 53 === 0 ? "file" + items : null, items % 29 === 0 ? "{\"epk\":1}" : null)
        items++
      }
    }
  }
  db.exec("COMMIT")
  return items
}

// ── OLD SQL (verbatim from db.ts before the rewrite) ───────────────────────
const OLD = {
  recent: `SELECT s.id, s.name, s.design,
        (SELECT MIN(w.created_at) FROM sofreh w WHERE COALESCE(w.group_id, w.id) = COALESCE(s.group_id, s.id)) AS created_at,
        (SELECT COUNT(*) FROM item i JOIN sofreh x ON x.id = i.sofreh_id WHERE COALESCE(x.group_id, x.id) = COALESCE(s.group_id, s.id)) AS items,
        (SELECT COUNT(*) FROM sofreh y WHERE COALESCE(y.group_id, y.id) = COALESCE(s.group_id, s.id)) AS pages,
        (SELECT MAX(COALESCE((SELECT MAX(i2.created_at) FROM item i2 JOIN sofreh x2 ON x2.id = i2.sofreh_id WHERE COALESCE(x2.group_id, x2.id) = COALESCE(s.group_id, s.id)), 0), s.created_at)) AS last
      FROM sofreh s
      WHERE s.id = (SELECT z.id FROM sofreh z WHERE COALESCE(z.group_id, z.id) = COALESCE(s.group_id, s.id) ORDER BY z.page DESC, z.created_at DESC LIMIT 1)
      ORDER BY last DESC
      LIMIT ?`,
  top: `SELECT s.id, s.name, s.design,
        (SELECT COUNT(*) FROM item i JOIN sofreh x ON x.id = i.sofreh_id WHERE COALESCE(x.group_id, x.id) = COALESCE(s.group_id, s.id)) AS items,
        (SELECT COUNT(*) FROM sofreh y WHERE COALESCE(y.group_id, y.id) = COALESCE(s.group_id, s.id)) AS pages,
        (SELECT MAX(created_at) FROM sofreh z WHERE COALESCE(z.group_id, z.id) = COALESCE(s.group_id, s.id)) AS last
      FROM sofreh s
      WHERE s.id = (SELECT w.id FROM sofreh w WHERE COALESCE(w.group_id, w.id) = COALESCE(s.group_id, s.id) ORDER BY w.page DESC, w.created_at DESC LIMIT 1)
      ORDER BY items DESC, last DESC
      LIMIT ?`,
  searchBase: (filterSql) => `SELECT g.id, g.name, g.design, g.created_at, g.items, g.pages, g.last
    FROM (
      SELECT
        (SELECT z.id FROM sofreh z WHERE COALESCE(z.group_id, z.id) = COALESCE(s.group_id, s.id) ORDER BY z.page DESC, z.created_at DESC LIMIT 1) AS id,
        s.name, s.design,
        (SELECT MIN(w.created_at) FROM sofreh w WHERE COALESCE(w.group_id, w.id) = COALESCE(s.group_id, s.id)) AS created_at,
        (SELECT COUNT(*) FROM item i JOIN sofreh x ON x.id = i.sofreh_id WHERE COALESCE(x.group_id, x.id) = COALESCE(s.group_id, s.id)) AS items,
        (SELECT COUNT(*) FROM sofreh y WHERE COALESCE(y.group_id, y.id) = COALESCE(s.group_id, s.id)) AS pages,
        (SELECT MAX(COALESCE((SELECT MAX(i2.created_at) FROM item i2 JOIN sofreh x2 ON x2.id = i2.sofreh_id WHERE COALESCE(x2.group_id, x2.id) = COALESCE(s.group_id, s.id)), 0), s.created_at)) AS last,
        (SELECT COUNT(*) FROM item i3 WHERE i3.sofreh_id = (SELECT z.id FROM sofreh z WHERE COALESCE(z.group_id, z.id) = COALESCE(s.group_id, s.id) ORDER BY z.page DESC, z.created_at DESC LIMIT 1)) AS latestItems,
        (SELECT COUNT(*) FROM item i4 JOIN sofreh x4 ON x4.id = i4.sofreh_id WHERE COALESCE(x4.group_id, x4.id) = COALESCE(s.group_id, s.id) AND i4.file_stored IS NOT NULL) AS files,
        (SELECT COUNT(*) FROM item i5 JOIN sofreh x5 ON x5.id = i5.sofreh_id WHERE COALESCE(x5.group_id, x5.id) = COALESCE(s.group_id, s.id) AND i5.audio_enc IS NOT NULL) AS voices
      FROM sofreh s
      WHERE s.page = 0
    ) g
    WHERE g.name LIKE ? ESCAPE '\\' AND ${filterSql}`,
  empty: `(SELECT COUNT(*) FROM sofreh s WHERE s.page = 0 AND NOT EXISTS (
          SELECT 1 FROM item i JOIN sofreh x ON x.id = i.sofreh_id
          WHERE COALESCE(x.group_id, x.id) = COALESCE(s.group_id, s.id)
        ))`,
}

// ── NEW SQL (must match src/lib/db.ts) ─────────────────────────────────────
const CHAIN_AGG = `agg AS MATERIALIZED (
    SELECT c.k, c.pages, c.first_at, c.last_page_at,
      l.id AS latest_id, l.name AS latest_name, l.design AS latest_design,
      l.created_at AS latest_created_at, l.rid AS latest_rid,
      COALESCE(g.items, 0) AS items, g.last_item, COALESCE(g.files, 0) AS files, COALESCE(g.voices, 0) AS voices,
      COALESCE(li.n, 0) AS latestItems
    FROM (SELECT COALESCE(group_id, id) AS k, COUNT(*) AS pages, MIN(created_at) AS first_at, MAX(created_at) AS last_page_at
      FROM sofreh GROUP BY k) c
    JOIN (SELECT id, name, design, created_at, k, rid FROM (
        SELECT id, name, design, created_at, COALESCE(group_id, id) AS k, rowid AS rid,
          ROW_NUMBER() OVER (PARTITION BY COALESCE(group_id, id) ORDER BY page DESC, created_at DESC, rowid ASC) AS rn
        FROM sofreh) WHERE rn = 1) l ON l.k = c.k
    LEFT JOIN (SELECT COALESCE(s.group_id, s.id) AS k, COUNT(*) AS items, MAX(i.created_at) AS last_item,
        SUM(i.file_stored IS NOT NULL) AS files, SUM(i.audio_enc IS NOT NULL) AS voices
      FROM item i JOIN sofreh s ON s.id = i.sofreh_id GROUP BY k) g ON g.k = c.k
    LEFT JOIN (SELECT sofreh_id, COUNT(*) AS n FROM item GROUP BY sofreh_id) li ON li.sofreh_id = l.id
  )`
const NEW = {
  recent: `WITH ${CHAIN_AGG}
      SELECT latest_id AS id, latest_name AS name, latest_design AS design, first_at AS created_at, items, pages,
        MAX(COALESCE(last_item, 0), latest_created_at) AS last
      FROM agg
      ORDER BY last DESC, latest_rid ASC
      LIMIT ?`,
  top: `WITH ${CHAIN_AGG}
      SELECT latest_id AS id, latest_name AS name, latest_design AS design, items, pages, last_page_at AS last
      FROM agg
      ORDER BY items DESC, last DESC, latest_rid ASC
      LIMIT ?`,
  search: (filterSql) => `SELECT g.id, g.name, g.design, g.created_at, g.items, g.pages, g.last, COUNT(*) OVER () AS total
    FROM (
      WITH ${CHAIN_AGG}
      SELECT a.latest_id AS id, s.name, s.design, a.first_at AS created_at, a.items, a.pages,
        MAX(COALESCE(a.last_item, 0), s.created_at) AS last, a.latestItems, a.files, a.voices, s.rowid AS rid
      FROM sofreh s
      JOIN agg a ON a.k = COALESCE(s.group_id, s.id)
      WHERE s.page = 0
    ) g
    WHERE g.name LIKE ? ESCAPE '\\' AND ${filterSql}
    ORDER BY g.last DESC, g.rid ASC
    LIMIT ? OFFSET ?`,
  searchCount: (filterSql) => `SELECT COUNT(*) AS n
    FROM (
      WITH ${CHAIN_AGG}
      SELECT s.name, s.design, a.items, a.pages, a.latestItems, a.files, a.voices
      FROM sofreh s
      JOIN agg a ON a.k = COALESCE(s.group_id, s.id)
      WHERE s.page = 0
    ) g
    WHERE g.name LIKE ? ESCAPE '\\' AND ${filterSql}`,
  empty: `(SELECT COUNT(*) FROM sofreh s WHERE s.page = 0 AND COALESCE(s.group_id, s.id) NOT IN (
          SELECT COALESCE(x.group_id, x.id) FROM item i JOIN sofreh x ON x.id = i.sofreh_id
        ))`,
}
const FILTER_SQL = { all: "1 = 1", empty: "g.items = 0", full: "g.latestItems >= 35", multi: "g.pages > 1", files: "g.files > 0", voice: "g.voices > 0", upload: "g.design = 'upload'" }

const plain = (rows) => rows.map((r) => ({ ...r }))
function compareAll(db, label, full = true) {
  for (const limit of [1, 5, 30, 10000])
    assert.deepEqual(plain(db.prepare(NEW.recent).all(limit)), plain(db.prepare(OLD.recent).all(limit)), `${label} recent limit=${limit}`)
  for (const limit of [1, 5, 10000])
    assert.deepEqual(plain(db.prepare(NEW.top).all(limit)), plain(db.prepare(OLD.top).all(limit)), `${label} top limit=${limit}`)
  // full matrix on the small edge seed; the old search SQL is seconds-slow at
  // bulk scale, so there a representative subset still covers every filter
  const queries = full ? ["", "گل", "%", "_", "\\", "sofreh 1", "zzz", "A"] : ["", "گل", "zzz"]
  const pages = full ? [[30, 0], [2, 1], [10000, 0], [2, 100]] : [[30, 0], [2, 1]]
  for (const q of queries)
    for (const [filter, sql] of Object.entries(FILTER_SQL))
      for (const [limit, offset] of pages) {
        const pattern = "%" + q.replace(/[%_\\]/g, (c) => "\\" + c) + "%"
        const oldTotal = db.prepare(`SELECT COUNT(*) AS n FROM (${OLD.searchBase(sql)})`).get(pattern).n
        const oldRows = plain(db.prepare(`${OLD.searchBase(sql)} ORDER BY g.last DESC LIMIT ? OFFSET ?`).all(pattern, limit, offset))
        // mirrors searchSofrehs in db.ts: total rides along via COUNT(*) OVER (),
        // with a count-only fallback when the page itself is empty
        const found = plain(db.prepare(NEW.search(sql)).all(pattern, limit, offset))
        const newTotal = found.length ? found[0].total : db.prepare(NEW.searchCount(sql)).get(pattern).n
        const newRows = found.map(({ total, ...r }) => r)
        assert.equal(newTotal, oldTotal, `${label} search total q=${q} filter=${filter}`)
        assert.deepEqual(newRows, oldRows, `${label} search q=${q} filter=${filter} limit=${limit} offset=${offset}`)
      }
  assert.equal(db.prepare(`SELECT ${NEW.empty} AS n`).get().n, db.prepare(`SELECT ${OLD.empty} AS n`).get().n, `${label} emptySofrehs`)
}

const edge = new DatabaseSync(":memory:")
edge.exec(SCHEMA)
seedEdge(edge)
t("equivalence on edge cases (multi-page, empty, reported, legacy, NULL group, ties, LIKE metachars)", () => compareAll(edge, "edge"))

const bulk = new DatabaseSync(":memory:")
bulk.exec(SCHEMA)
const bulkItems = seedBulk(bulk)
const bulkSofrehs = bulk.prepare("SELECT COUNT(*) AS n FROM sofreh").get().n
console.log(`bulk seed: ${bulkSofrehs} sofreh rows, ${bulkItems} items`)
t("equivalence at production scale", () => compareAll(bulk, "bulk", false))

// ── Timing ─────────────────────────────────────────────────────────────────
function time(label, fn, runs = 3) {
  const times = []
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now()
    fn()
    times.push(performance.now() - t0)
  }
  times.sort((a, b) => a - b)
  console.log(`${label}: ${times[1].toFixed(1)}ms (median of ${runs})`)
  return times[1]
}
console.log("\n-- old vs new on bulk seed --")
time("recentSofrehs OLD", () => bulk.prepare(OLD.recent).all(30))
time("recentSofrehs NEW", () => bulk.prepare(NEW.recent).all(30))
time("topSofrehs OLD", () => bulk.prepare(OLD.top).all(5))
time("topSofrehs NEW", () => bulk.prepare(NEW.top).all(5))
time("searchSofrehs OLD (total+rows)", () => {
  bulk.prepare(`SELECT COUNT(*) AS n FROM (${OLD.searchBase(FILTER_SQL.all)})`).get("%%")
  bulk.prepare(`${OLD.searchBase(FILTER_SQL.all)} ORDER BY g.last DESC LIMIT ? OFFSET ?`).all("%%", 30, 0)
})
time("searchSofrehs NEW (single query)", () => {
  bulk.prepare(NEW.search(FILTER_SQL.all)).all("%%", 30, 0)
})
time("emptySofrehs OLD", () => bulk.prepare(`SELECT ${OLD.empty} AS n`).get())
time("emptySofrehs NEW", () => bulk.prepare(`SELECT ${NEW.empty} AS n`).get())

console.log("\n-- audit of neighbouring queries (bulk seed) --")
const HOUR_SQL = "CAST(((created_at + 12600000) % 86400000) / 3600000 AS INTEGER)"
time("hourlyActivity(all)", () => bulk.prepare(`SELECT ${HOUR_SQL} AS hour, COUNT(*) AS n FROM item GROUP BY hour ORDER BY hour`).all(), 5)
time("hourItems(all, 21)", () => bulk.prepare(`SELECT i.id FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE CAST(((i.created_at + 12600000) % 86400000) / 3600000 AS INTEGER) = 21 ORDER BY i.created_at DESC LIMIT 20`).all(), 5)
time("topGuests", () => bulk.prepare("SELECT MAX(guest) AS guest, COUNT(*) AS n, MAX(created_at) AS last FROM item WHERE guest_hash IS NOT NULL GROUP BY guest_hash ORDER BY n DESC, last DESC LIMIT 5").all(), 5)
time("reportedItems", () => bulk.prepare("SELECT i.id FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE i.reported = 1 ORDER BY i.created_at DESC LIMIT 50").all(), 5)
time("recentItems", () => bulk.prepare("SELECT i.id FROM item i JOIN sofreh s ON s.id = i.sofreh_id ORDER BY i.created_at DESC LIMIT 20").all(), 5)
time("countChainItems", () => bulk.prepare("SELECT COUNT(*) AS n FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE i.reported = 0 AND (s.group_id = ? OR s.id = ?)").get("s100p0", "s100p0"), 5)
time("guestItemInChain", () => bulk.prepare("SELECT i.id FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE (s.group_id = ? OR s.id = ?) AND i.guest_hash = ? LIMIT 1").get("s100p0", "s100p0", "bgh999999"), 5)
time("sofrehPages", () => bulk.prepare("SELECT id FROM sofreh WHERE group_id = ? OR id = ? ORDER BY page ASC, created_at ASC").all("s100p0", "s100p0"), 5)

console.log("\n-- with candidate indexes sofreh(group_id), item(created_at) --")
bulk.exec("CREATE INDEX sofreh_group ON sofreh (group_id); CREATE INDEX item_created ON item (created_at);")
time("recentSofrehs NEW +idx", () => bulk.prepare(NEW.recent).all(30))
time("countChainItems +idx", () => bulk.prepare("SELECT COUNT(*) AS n FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE i.reported = 0 AND (s.group_id = ? OR s.id = ?)").get("s100p0", "s100p0"), 5)
time("guestItemInChain +idx", () => bulk.prepare("SELECT i.id FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE (s.group_id = ? OR s.id = ?) AND i.guest_hash = ? LIMIT 1").get("s100p0", "s100p0", "bgh999999"), 5)
time("sofrehPages +idx", () => bulk.prepare("SELECT id FROM sofreh WHERE group_id = ? OR id = ? ORDER BY page ASC, created_at ASC").all("s100p0", "s100p0"), 5)
time("recentItems +idx", () => bulk.prepare("SELECT i.id FROM item i JOIN sofreh s ON s.id = i.sofreh_id ORDER BY i.created_at DESC LIMIT 20").all(), 5)
time("hourItems(all, 21) +idx", () => bulk.prepare(`SELECT i.id FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE CAST(((i.created_at + 12600000) % 86400000) / 3600000 AS INTEGER) = 21 ORDER BY i.created_at DESC LIMIT 20`).all(), 5)
bulk.exec("DROP INDEX sofreh_group; DROP INDEX item_created;")

console.log("\n-- local dir scan (storageStats fallback) --")
for (const count of [200, 1000, 3000]) {
  const dir = mkdtempSync(join(tmpdir(), "yalda-uploads-"))
  for (let i = 0; i < count; i++) writeFileSync(join(dir, `photo${i}.webp`), "x".repeat(100))
  time(`scan ${count} files`, () => {
    let c = 0, b = 0
    for (const f of readdirSync(dir)) {
      const st = statSync(join(dir, f))
      if (st.isFile()) { c++; b += st.size }
    }
    return [c, b]
  }, 5)
}

// ── Function level: the real db.ts against a seeded DATA_DIR ───────────────
{
  const { createJiti } = await import("../node_modules/jiti/lib/jiti.mjs")
  const { dirname } = await import("node:path")
  const root = dirname(new URL("../package.json", import.meta.url).pathname)
  const dataDir = mkdtempSync(join(tmpdir(), "yalda-admin-query-"))
  mkdirSync(join(dataDir, "uploads"), { recursive: true })
  for (let i = 0; i < 3; i++) writeFileSync(join(dataDir, "uploads", `p${i}.webp`), "x".repeat(10))
  const file = new DatabaseSync(join(dataDir, "sofreh.db"))
  file.exec(SCHEMA)
  seedEdge(file)
  seedBulk(file)
  file.close()
  process.env.DATA_DIR = dataDir
  const jiti = createJiti(join(root, "package.json"), { alias: { "@": join(root, "src") } })
  const dbts = await jiti.import(join(root, "src/lib/db.ts"))
  // first call runs migrations (group_id backfill, new indexes); compare after
  dbts.recentSofrehs(1)
  const check = new DatabaseSync(join(dataDir, "sofreh.db"), { readOnly: true })
  t("db.ts functions match old SQL on seeded DATA_DIR", () => {
    assert.deepEqual(dbts.recentSofrehs(30), plain(check.prepare(OLD.recent).all(30)))
    assert.deepEqual(dbts.recentSofrehs(10000), plain(check.prepare(OLD.recent).all(10000)))
    assert.deepEqual(dbts.topSofrehs(5), plain(check.prepare(OLD.top).all(5)))
    for (const [q, filter] of [["", "all"], ["گل", "multi"], ["zzz", "all"], ["", "empty"], ["", "full"], ["", "files"], ["", "voice"], ["", "upload"], ["گل", "upload"], ["گل", "voice"], ["zzz", "voice"]]) {
      const pattern = "%" + q.replace(/[%_\\]/g, (c) => "\\" + c) + "%"
      const sql = FILTER_SQL[filter]
      const oldTotal = check.prepare(`SELECT COUNT(*) AS n FROM (${OLD.searchBase(sql)})`).get(pattern).n
      const oldRows = plain(check.prepare(`${OLD.searchBase(sql)} ORDER BY g.last DESC LIMIT ? OFFSET ?`).all(pattern, 30, 0))
      assert.deepEqual(dbts.searchSofrehs(q, filter, 30, 0), { total: oldTotal, rows: oldRows }, `search ${q}/${filter}`)
    }
    const extra = dbts.adminExtraStats()
    assert.equal(extra.emptySofrehs, check.prepare(`SELECT ${OLD.empty} AS n`).get().n)
  })
  check.close()
}

console.log(`\n${passed} equivalence tests passed`)
