// Sofreh cap checks: creation blocked at the cap with the kind message,
// continuation pages still open at the cap (they are not new sofrehs),
// raising the cap from admin re-enables creation, 0 = unlimited, and the
// admin endpoint is 404 unauthenticated.
// Run after `npm run build` with: node scripts/sofreh-cap-test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { mkdtempSync, openSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

const PORT = 3843
const BASE = "http://127.0.0.1:" + PORT
const SLUG = "test-admin-path-1234"
const TOKEN = "test-admin-token"

let passed = 0
const t = async (name, fn) => {
  await fn()
  passed++
  console.log("ok", name)
}

const dataDir = mkdtempSync(join(tmpdir(), "yalda-sofreh-cap-"))
const log = openSync(`/tmp/sofreh-cap-server-${PORT}.log`, "w")
const server = spawn("./node_modules/.bin/next", ["start", "-p", String(PORT)], {
  env: { ...process.env, DATA_DIR: dataDir, SITE_URL: BASE, ADMIN_PATH: SLUG },
  stdio: ["ignore", log, log],
})

async function waitUp() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + "/api/sofreh/" + "z".repeat(24) + "/items")
      if (r.status === 404) return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error("server did not come up")
}

const b64u = (bytes) => Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")

async function makeKeys(password) {
  const subtle = globalThis.crypto.subtle
  const kdfSalt = b64u(randomBytes(16))
  const pwKey = await subtle.importKey("raw", Buffer.from(password), "PBKDF2", false, ["deriveBits"])
  const master = await subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: Buffer.from(kdfSalt.replace(/-/g, "+").replace(/_/g, "/"), "base64"), iterations: 600_000 },
    pwKey,
    256,
  )
  const hk = await subtle.importKey("raw", master, "HKDF", false, ["deriveBits", "deriveKey"])
  const authKey = b64u(await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: Buffer.from("sofreh auth v1") }, hk, 256))
  const wrapKey = await subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: Buffer.from("sofreh wrap v1") }, hk, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
  const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])
  const pub = await subtle.exportKey("jwk", kp.publicKey)
  const iv = randomBytes(12)
  const ct = await subtle.encrypt({ name: "AES-GCM", iv }, wrapKey, await subtle.exportKey("pkcs8", kp.privateKey))
  return { kdfSalt, authKey, pubKey: JSON.stringify({ kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y }), wrappedKey: JSON.stringify({ iv: b64u(iv), ct: b64u(ct) }) }
}

const keys = await makeKeys("test-password-123")
async function create(name) {
  const form = new FormData()
  form.set("name", name)
  form.set("design", "toranj")
  for (const [k, v] of Object.entries(keys)) form.set(k, v)
  return fetch(BASE + "/api/sofreh", { method: "POST", body: form })
}

const db = () => new DatabaseSync(join(dataDir, "sofreh.db"))
const setCap = (max, cookie) =>
  fetch(BASE + "/api/admin/max-sofrehs", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: `__Host-sofreh_admin=${TOKEN}` } : {}) },
    body: JSON.stringify({ max }),
  })

try {
  await waitUp()
  const d = db()
  d.prepare("INSERT INTO settings (key, value) VALUES ('max_sofrehs', '2')").run()
  d.prepare("INSERT INTO admin_session (token_hash, expires_at) VALUES (?, ?)").run(createHash("sha256").update(TOKEN).digest("hex"), Date.now() + 3600_000)
  d.close()

  let firstId
  await t("creation works under the cap", async () => {
    const r1 = await create("اولی")
    assert.equal(r1.status, 200)
    firstId = (await r1.json()).id
    assert.ok(firstId)
    const r2 = await create("دومی")
    assert.equal(r2.status, 200)
    assert.ok((await r2.json()).id)
  })

  await t("creation is blocked at the cap with the kind message", async () => {
    const res = await create("سومی")
    assert.equal(res.status, 409)
    assert.match((await res.json()).error, /متاسفانه برای انداختن سفره جدید جا نداریم/)
    // home is a cached shell now; capacity reaches it via /api/status
    const status = await (await fetch(BASE + "/api/status")).json()
    assert.equal(status.full, true)
  })

  await t("continuation page still opens at the cap", async () => {
    // fill the first sofreh's page to MAX_ITEMS (35) directly, then place one
    // more gift: it must spill to a continuation page, cap or no cap
    const d = db()
    // legacy sofreh (no pub key) so the guest placement can carry plaintext
    d.prepare("UPDATE sofreh SET pub_key = NULL WHERE id = ?").run(firstId)
    const ins = d.prepare("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at) VALUES (?, ?, 'pomegranate', 0.5, 0.5, ?, '', ?)")
    for (let i = 0; i < 35; i++) ins.run("f".repeat(20) + String(i).padStart(4, "0"), firstId, "مهمون" + i, Date.now())
    d.close()
    const res = await fetch(`${BASE}/api/sofreh/${firstId}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "watermelon", x: 0.3, y: 0.3, guest: "تازه", message: "یلدا مبارک", website: "" }),
    })
    assert.equal(res.status, 200)
    const d2 = db()
    const pages = d2.prepare("SELECT COUNT(*) AS n FROM sofreh WHERE group_id = ?").get(firstId).n
    const logical = d2.prepare("SELECT COUNT(DISTINCT group_id) AS n FROM sofreh").get().n
    d2.close()
    assert.equal(pages, 2, "continuation page created")
    assert.equal(logical, 2, "logical count unchanged by the extra page")
    // and a new sofreh is still blocked
    const blocked = await create("سومی")
    assert.equal(blocked.status, 409)
  })

  await t("admin endpoint is 404 unauthenticated and validates input", async () => {
    assert.equal((await setCap(5, false)).status, 404)
    assert.equal((await setCap(-1, true)).status, 400)
    assert.equal((await setCap(2.5, true)).status, 400)
  })

  await t("raising the cap from admin re-enables creation", async () => {
    const res = await setCap(3, true)
    assert.equal(res.status, 200)
    const data = await res.json()
    assert.equal(data.max, 3)
    assert.equal(data.count, 2)
    const created = await create("سومی")
    assert.equal(created.status, 200)
    assert.ok((await created.json()).id)
    const blocked = await create("چهارمی")
    assert.equal(blocked.status, 409)
  })

  await t("cap 0 means unlimited", async () => {
    assert.equal((await setCap(0, true)).status, 200)
    for (const name of ["چهارمی", "پنجمی"]) {
      const res = await create(name)
      assert.equal(res.status, 200)
      assert.ok((await res.json()).id)
    }
  })

  console.log(passed + " passed")
} finally {
  server.kill()
}
