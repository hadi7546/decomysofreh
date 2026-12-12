// HTTP tests for the owner "hide names" toggle: chain-wide hide_names,
// owner-session-only API, guest page renders no name labels while on and
// names are stripped server-side from the guest payload (inspect element /
// API reveal nothing), owner and admin still see names (admin never sees
// message text), continuation pages follow the setting.
// Run after `npm run build` with: node scripts/hide-names-test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { mkdtempSync, openSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

const PORT = 3829
const BASE = "http://127.0.0.1:" + PORT
const GUEST1 = "مهمون‌خاص‌یک"
const GUEST2 = "مهمون‌خاص‌دو"

let passed = 0
const t = async (name, fn) => {
  await fn()
  passed++
  console.log("ok", name)
}

const dataDir = mkdtempSync(join(tmpdir(), "yalda-hide-names-"))
const log = openSync(`/tmp/hide-names-server-${PORT}.log`, "w")
const server = spawn("./node_modules/.bin/next", ["start", "-p", String(PORT)], {
  env: { ...process.env, DATA_DIR: dataDir, SITE_URL: BASE },
  stdio: ["ignore", log, log],
})

async function waitUp() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + "/")
      if (r.status === 200) return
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

const db = () => new DatabaseSync(join(dataDir, "sofreh.db"))
const hideNamesOf = (id) => {
  const d = db()
  const rows = d.prepare("SELECT hide_names FROM sofreh WHERE group_id = ? OR id = ? ORDER BY page").all(id, id)
  d.close()
  return rows.map((r) => r.hide_names)
}

try {
  await waitUp()
  let id, pageId
  const token = "test-owner-token"
  const cookie = { Cookie: `__Host-sofreh_owner=${token}` }

  await t("create sofreh with seeded gifts on two pages, names shown by default", async () => {
    const keys = await makeKeys("test-password-123")
    const form = new FormData()
    form.set("name", "تارا")
    form.set("design", "toranj")
    for (const [k, v] of Object.entries(keys)) form.set(k, v)
    const res = await fetch(BASE + "/api/sofreh", { method: "POST", body: form })
    assert.equal(res.status, 200)
    id = (await res.json()).id
    pageId = "p".repeat(24)
    const d = db()
    d.prepare("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, group_id, page) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 1)").run(
      pageId, "00".repeat(16), "00".repeat(32), "تارا", "toranj", Date.now(), id,
    )
    const item = d.prepare("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at) VALUES (?, ?, 'pomegranate', 0.5, 0.5, ?, ?, ?)")
    item.run("a".repeat(24), id, GUEST1, "متن‌مخفی‌خاص", Date.now())
    item.run("b".repeat(24), pageId, GUEST2, "", Date.now())
    d.prepare("INSERT INTO session (token_hash, sofreh_id, expires_at) VALUES (?, ?, ?)").run(createHash("sha256").update(token).digest("hex"), id, Date.now() + 3600_000)
    d.close()
    assert.deepEqual(hideNamesOf(id), [0, 0])
    const html = await (await fetch(`${BASE}/s/${id}`)).text()
    assert.ok(html.includes(`aria-label="انار از ${GUEST1}"`), "name label rendered")
    assert.ok(html.includes("اسم‌هاشون رو توی سفره می‌بینی"), "count line mentions names")
  })

  await t("unauthenticated toggle attempt is rejected", async () => {
    const res = await fetch(`${BASE}/api/sofreh/${id}/owner/hide-names`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hideNames: true }),
    })
    assert.equal(res.status, 401)
    assert.deepEqual(hideNamesOf(id), [0, 0])
  })

  await t("owner toggles on: chain-wide, guest labels gone", async () => {
    const res = await fetch(`${BASE}/api/sofreh/${id}/owner/hide-names`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...cookie },
      body: JSON.stringify({ hideNames: true }),
    })
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { ok: true, hideNames: true })
    assert.deepEqual(hideNamesOf(id), [1, 1], "both pages updated")
    const html = await (await fetch(`${BASE}/s/${id}`)).text()
    assert.ok(!html.includes(GUEST1), "page 1 name stripped from guest payload")
    assert.ok(!html.includes(GUEST2), "continuation page name stripped from guest payload")
    assert.ok(!html.includes("اسم‌هاشون رو توی سفره می‌بینی"), "count line no longer promises names")
  })

  await t("owner still sees names and the flag", async () => {
    const res = await fetch(`${BASE}/api/sofreh/${id}/owner`, { headers: cookie })
    assert.equal(res.status, 200)
    const data = await res.json()
    assert.equal(data.sofreh.hideNames, true)
    const guests = data.pages.flatMap((p) => p.items.map((i) => i.guest))
    assert.deepEqual(guests.sort(), [GUEST1, GUEST2].sort())
  })

  await t("admin sees guest names chain-wide, never message text; unauthenticated blocked", async () => {
    const anon = await fetch(`${BASE}/api/admin/guests?id=${id}`)
    assert.equal(anon.status, 404, "unauthenticated admin guests blocked")
    const d = db()
    d.prepare("INSERT INTO admin_session (token_hash, expires_at) VALUES (?, ?)").run(
      createHash("sha256").update("test-admin-token").digest("hex"), Date.now() + 3600_000,
    )
    d.close()
    const res = await fetch(`${BASE}/api/admin/guests?id=${id}`, { headers: { Cookie: "__Host-sofreh_admin=test-admin-token" } })
    assert.equal(res.status, 200)
    const text = await res.text()
    assert.ok(!text.includes("متن‌مخفی‌خاص"), "message text never reaches admin")
    const data = JSON.parse(text)
    assert.equal(data.total, 2)
    assert.deepEqual(data.rows.map((r) => r.guest).sort(), [GUEST1, GUEST2].sort(), "admin sees names while hidden from guests")
  })

  await t("owner toggles off: names back on the guest page", async () => {
    const res = await fetch(`${BASE}/api/sofreh/${id}/owner/hide-names`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...cookie },
      body: JSON.stringify({ hideNames: false }),
    })
    assert.equal(res.status, 200)
    assert.deepEqual(hideNamesOf(id), [0, 0])
    const html = await (await fetch(`${BASE}/s/${id}`)).text()
    assert.ok(html.includes(`aria-label="انار از ${GUEST1}"`), "name label back")
    assert.ok(html.includes(GUEST2), "names back in guest payload")
  })

  await t("bad body is rejected", async () => {
    const res = await fetch(`${BASE}/api/sofreh/${id}/owner/hide-names`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...cookie },
      body: JSON.stringify({ hideNames: "yes" }),
    })
    assert.equal(res.status, 400)
  })

  console.log(`\n${passed} hide-names tests passed`)
} finally {
  server.kill()
}
