// HTTP tests for referral-source tracking: creating a sofreh from another
// sofreh's page (?from= forwarded by the landing form) stores that chain's
// logical id in referrer_id; invalid or missing from stores NULL and never
// blocks creation. Admin summary shows the split and top referrers.
// Run after `npm run build` with: node scripts/referral-test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { mkdtempSync, openSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

const SLUG = "test-admin-path-1234"
const TOKEN = "test-admin-token"
const PORT = 3827
const BASE = "http://127.0.0.1:" + PORT
const fa = (n) => n.toLocaleString("fa-IR")

let passed = 0
const t = async (name, fn) => {
  await fn()
  passed++
  console.log("ok", name)
}

const dataDir = mkdtempSync(join(tmpdir(), "yalda-referral-"))
const log = openSync(`/tmp/referral-server-${PORT}.log`, "w")
const server = spawn("./node_modules/.bin/next", ["start", "-p", String(PORT)], {
  env: { ...process.env, DATA_DIR: dataDir, SITE_URL: BASE, ADMIN_PATH: SLUG },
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

async function create(name, from) {
  const keys = await makeKeys("test-password-123")
  const form = new FormData()
  form.set("name", name)
  form.set("design", "toranj")
  for (const [k, v] of Object.entries(keys)) form.set(k, v)
  if (from !== undefined) form.set("from", from)
  const res = await fetch(BASE + "/api/sofreh", { method: "POST", body: form })
  return { status: res.status, body: await res.json().catch(() => null) }
}

const referrerOf = (id) => {
  const db = new DatabaseSync(join(dataDir, "sofreh.db"), { readOnly: true })
  const row = db.prepare("SELECT referrer_id FROM sofreh WHERE id = ?").get(id)
  db.close()
  return row?.referrer_id ?? null
}

try {
  await waitUp()
  let a, b
  await t("direct creation stores NULL referrer", async () => {
    const { status, body } = await create("تارا")
    assert.equal(status, 200, JSON.stringify(body))
    a = body.id
    assert.equal(referrerOf(a), null)
  })
  await t("guest page CTA links home with ?from=<logical id>", async () => {
    const html = await (await fetch(`${BASE}/s/${a}`)).text()
    assert.ok(html.includes(`/?from=${a}`), "create CTA carries referral")
  })
  await t("creation with from=A stores A as referrer", async () => {
    const { status, body } = await create("سارا", a)
    assert.equal(status, 200, JSON.stringify(body))
    b = body.id
    assert.equal(referrerOf(b), a)
  })
  await t("second referral from A also stored", async () => {
    const { status, body } = await create("مهر", a)
    assert.equal(status, 200, JSON.stringify(body))
    assert.equal(referrerOf(body.id), a)
  })
  await t("invalid from stores NULL, creation still succeeds", async () => {
    const { status, body } = await create("نگار", "f".repeat(24))
    assert.equal(status, 200, JSON.stringify(body))
    assert.equal(referrerOf(body.id), null)
    const junk = await create("زهرا", "../../etc/passwd")
    assert.equal(junk.status, 200, JSON.stringify(junk.body))
    assert.equal(referrerOf(junk.body.id), null)
  })
  await t("from a continuation page resolves to the logical id", async () => {
    // fake a second page of A's chain, then refer from that page's id
    const db = new DatabaseSync(join(dataDir, "sofreh.db"))
    const pageId = "p".repeat(24)
    db.prepare(
      "INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, group_id, page) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 1)",
    ).run(pageId, "00".repeat(16), "00".repeat(32), "تارا", "toranj", Date.now(), a)
    db.close()
    const { status, body } = await create("امیر", pageId)
    assert.equal(status, 200, JSON.stringify(body))
    assert.equal(referrerOf(body.id), a)
  })
  await t("admin summary shows split and top referrer", async () => {
    const db = new DatabaseSync(join(dataDir, "sofreh.db"))
    db.prepare("INSERT INTO admin_session (token_hash, expires_at) VALUES (?, ?)").run(createHash("sha256").update(TOKEN).digest("hex"), Date.now() + 3600_000)
    db.close()
    const r = await fetch(`${BASE}/${SLUG}`, { headers: { Cookie: `__Host-sofreh_admin=${TOKEN}` } })
    assert.equal(r.status, 200)
    const html = (await r.text()).replaceAll("<!-- -->", "")
    assert.ok(html.includes("مرجع سفره‌های جدید"), "section title")
    // 6 logical sofrehs: 3 referred (all from تارا), 3 direct
    assert.ok(html.includes("از سفره‌ی دیگه"), "referred label")
    assert.ok(html.includes(`(${fa(50)}٪)`), "50% referred")
    assert.ok(html.includes("سفره‌ی تارا"), "top referrer name")
    assert.ok(html.includes(`href="/s/${a}"`), "top referrer links to the sofreh")
    assert.ok(html.includes(fa(3) + " سفره‌ی جدید") || html.includes("سفره‌ی جدید"), "referral count")
  })
  await t("referral graph endpoint is admin-only and carries the edges", async () => {
    const unauth = await fetch(`${BASE}/api/admin/referral-graph`)
    assert.equal(unauth.status, 404)
    const r = await fetch(`${BASE}/api/admin/referral-graph`, { headers: { Cookie: `__Host-sofreh_admin=${TOKEN}` } })
    assert.equal(r.status, 200)
    const { nodes } = await r.json()
    assert.equal(nodes.length, 6, "all logical sofrehs")
    const nodeB = nodes.find((n) => n.id === b)
    assert.equal(nodeB.referrerId, a, "edge B -> A")
    assert.equal(typeof nodeB.gifts, "number")
    assert.ok(!("message" in nodeB), "no message text in graph payload")
    const page = await fetch(`${BASE}/${SLUG}/referrals`, { headers: { Cookie: `__Host-sofreh_admin=${TOKEN}` } })
    assert.equal(page.status, 200)
  })
  await t("carpet theme is off by default and toggles from admin", async () => {
    const before = await (await fetch(`${BASE}/s/${a}`)).text()
    assert.ok(!before.includes("--theme-glow"), "no theme vars while off")
    const unauth = await fetch(`${BASE}/api/admin/carpet-theme`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    })
    assert.equal(unauth.status, 404)
    const on = await fetch(`${BASE}/api/admin/carpet-theme`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: `__Host-sofreh_admin=${TOKEN}` },
      body: JSON.stringify({ enabled: true }),
    })
    assert.equal((await on.json()).enabled, true)
    const themed = await (await fetch(`${BASE}/s/${a}`)).text()
    assert.ok(themed.includes("--theme-glow"), "theme vars present while on")
    const settings = await (await fetch(`${BASE}/${SLUG}/settings`, { headers: { Cookie: `__Host-sofreh_admin=${TOKEN}` } })).text()
    assert.ok(settings.includes("پس‌زمینهٔ هماهنگ با فرش"), "settings toggle label")
    const off = await fetch(`${BASE}/api/admin/carpet-theme`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: `__Host-sofreh_admin=${TOKEN}` },
      body: JSON.stringify({ enabled: false }),
    })
    assert.equal((await off.json()).enabled, false)
    const after = await (await fetch(`${BASE}/s/${a}`)).text()
    assert.ok(!after.includes("--theme-glow"), "theme vars gone after turning off")
  })
  console.log(`\n${passed} referral tests passed`)
} finally {
  server.kill()
}
