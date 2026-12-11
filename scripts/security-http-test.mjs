// HTTP regression tests for the security fixes, against a real production
// build on a temp DATA_DIR. Run with: node scripts/security-http-test.mjs
// Seeds the DB directly (legacy + E2E sofrehs, file items, a corrupt enc),
// then exercises the routes over HTTP, including chunked bodies with no
// Content-Length and spoofed X-Forwarded-For headers.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { randomBytes, scryptSync, createHash } from "node:crypto"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import http from "node:http"
import { openSync } from "node:fs"

const serverLog = openSync("/tmp/sec-http-server.log", "w")

const PORT = 3749
const BASE = "http://127.0.0.1:" + PORT
const DATA_DIR = mkdtempSync(join(tmpdir(), "yalda-sec-http-"))
const ADMIN_PASSWORD = "admin-test-pw"
const ADMIN_PATH = "test-admin-path-1234"
const salt = randomBytes(16)
const ADMIN_PASSWORD_HASH = "scrypt$" + salt.toString("hex") + "$" + scryptSync(ADMIN_PASSWORD, salt, 32).toString("hex")

const server = spawn("./node_modules/.bin/next", ["start", "-p", String(PORT)], {
  env: { ...process.env, DATA_DIR, ADMIN_PATH, ADMIN_PASSWORD_HASH, SITE_URL: BASE, UNLOCK_AT: "2020-01-01T00:00:00+03:30" },
  stdio: ["ignore", serverLog, serverLog],
})
const kill = () => server.kill("SIGTERM")
process.on("exit", kill)

const waitUp = async () => {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + "/")
      if (r.status === 200) break
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  // touch a route that opens the DB, then wait for the schema to exist
  await fetch(BASE + "/api/sofreh/nope123/owner/login").catch(() => {})
  for (let i = 0; i < 60; i++) {
    try {
      const probe = new DatabaseSync(join(DATA_DIR, "sofreh.db"))
      probe.prepare("SELECT 1 FROM sofreh").get()
      probe.close()
      return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error("server did not come up")
}

// raw chunked POST with no Content-Length (fetch always sets one for strings)
function chunkedPost(path, chunks, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: PORT, path, method: "POST", headers: { "content-type": "application/json", ...headers } }, (res) => {
      let body = ""
      res.on("data", (c) => (body += c))
      res.on("end", () => resolve({ status: res.statusCode, body }))
    })
    req.on("error", reject)
    for (const c of chunks) req.write(c)
    req.end()
  })
}

let passed = 0
const t = async (name, fn) => {
  await fn()
  passed++
  console.log("ok", name)
}

await waitUp()

// ── seed ───────────────────────────────────────────────────────
const db = new DatabaseSync(join(DATA_DIR, "sofreh.db"))
const ownerSalt = randomBytes(16)
const ownerPw = "owner-test-pw"
const ownerHash = scryptSync(ownerPw, ownerSalt, 32).toString("hex")
const LEGACY = "legacysofreh0001"
const FILE_GROUP = "1ZLq6SgjyZi1mFWH"
const E2E = "e2esofreh0000001"
db.prepare("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, kdf_salt, pub_key, wrapped_key, group_id, page) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, 0)").run(
  LEGACY, ownerSalt.toString("hex"), ownerHash, "legacy", "red", null, Date.now(), LEGACY,
)
db.prepare("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, kdf_salt, pub_key, wrapped_key, group_id, page) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, 0)").run(
  FILE_GROUP, ownerSalt.toString("hex"), ownerHash, "filegroup", "red", null, Date.now(), FILE_GROUP,
)
db.prepare("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, kdf_salt, pub_key, wrapped_key, group_id, page) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)").run(
  E2E, ownerSalt.toString("hex"), ownerHash, "e2e", "red", null, Date.now(), "salt", "pub", "wrap", E2E,
)
const fileItem = randomBytes(12).toString("hex")
const reportedItem = randomBytes(12).toString("hex")
const corruptItem = randomBytes(12).toString("hex")
const insItem = db.prepare("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, enc, reported, guest_hash, file_name, file_stored, file_size, created_at) VALUES (?, ?, 'tea', 0.5, 0.5, 'guest', '', ?, ?, NULL, ?, ?, ?, ?)")
insItem.run(fileItem, LEGACY, "not-json{{{", 0, "a'b%c.txt", randomBytes(16).toString("hex"), 123, Date.now())
insItem.run(reportedItem, LEGACY, null, 1, "rep.txt", randomBytes(16).toString("hex"), 10, Date.now())
insItem.run(corruptItem, E2E, "not-json{{{", 0, null, null, null, Date.now())
const e2eToken = randomBytes(32).toString("base64url")
db.prepare("INSERT INTO session (token_hash, sofreh_id, expires_at) VALUES (?, ?, ?)").run(
  createHash("sha256").update(e2eToken).digest("hex"), E2E, Date.now() + 3600_000,
)
const ownerCookie = "__Host-sofreh_owner=" + encodeURIComponent(e2eToken)

// ── H-1 ────────────────────────────────────────────────────────
await t("H-1 large JSON to items returns 413", async () => {
  const r = await fetch(BASE + "/api/sofreh/" + LEGACY + "/items", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": "10.0.1.1", connection: "close" }, body: JSON.stringify({ message: "x".repeat(20_000) }) })
  assert.equal(r.status, 413)
})
await t("H-1 chunked JSON with no content-length returns 413 fast", async () => {
  const start = Date.now()
  const r = await chunkedPost("/api/sofreh/" + LEGACY + "/items", ['{"message":"', "x".repeat(20_000), '"}'], { "x-real-ip": "10.0.1.2" })
  assert.equal(r.status, 413)
  assert.ok(Date.now() - start < 5000, "took " + (Date.now() - start) + "ms")
})
await t("H-1 large multipart to sofreh-create returns 413", async () => {
  const form = new FormData()
  form.set("blob", new Blob(["x".repeat(3_000_000)]))
  const r = await fetch(BASE + "/api/sofreh", { method: "POST", headers: { "x-real-ip": "10.0.1.3", connection: "close" }, body: form })
  assert.equal(r.status, 413)
})
await t("H-1 small placement still works", async () => {
  const r = await fetch(BASE + "/api/sofreh/" + LEGACY + "/items", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": "10.0.1.4" }, body: JSON.stringify({ kind: "tea", x: 0.5, y: 0.5, guest: "tester", message: "سلام" }) })
  assert.equal(r.status, 200)
})

// ── L-2 server-side file check ─────────────────────────────────
await t("L-2 MZ file rejected, plain text accepted", async () => {
  const mz = new FormData()
  mz.set("kind", "tea"); mz.set("x", "0.5"); mz.set("y", "0.5"); mz.set("guest", "mzguest"); mz.set("message", "hi")
  mz.set("file", new Blob([new Uint8Array([0x4d, 0x5a, 0x90, 0x00])], { type: "application/octet-stream" }), "note.txt")
  const r1 = await fetch(BASE + "/api/sofreh/" + FILE_GROUP + "/items", { method: "POST", headers: { "x-real-ip": "10.0.1.5" }, body: mz })
  assert.equal(r1.status, 400)
  const ok = new FormData()
  ok.set("kind", "tea"); ok.set("x", "0.5"); ok.set("y", "0.5"); ok.set("guest", "okguest"); ok.set("message", "hi")
  ok.set("file", new Blob(["hello"], { type: "text/plain" }), "note.txt")
  const r2 = await fetch(BASE + "/api/sofreh/" + FILE_GROUP + "/items", { method: "POST", headers: { "x-real-ip": "10.0.1.6" }, body: ok })
  assert.equal(r2.status, 200)
  const sh = new FormData()
  sh.set("kind", "tea"); sh.set("x", "0.5"); sh.set("y", "0.5"); sh.set("guest", "shguest"); sh.set("message", "hi")
  sh.set("file", new Blob(["#!/bin/sh\nid"], { type: "text/plain" }), "run.sh")
  const r3 = await fetch(BASE + "/api/sofreh/" + FILE_GROUP + "/items", { method: "POST", headers: { "x-real-ip": "10.0.1.7" }, body: sh })
  assert.equal(r3.status, 400)
})

// ── M-1 + M-2 ──────────────────────────────────────────────────
await t("M-1 five fails lock only that IP+account", async () => {
  const login = (ip, body) => fetch(BASE + "/api/sofreh/" + LEGACY + "/owner/login", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify(body) })
  for (let i = 0; i < 5; i++) assert.equal((await login("10.0.2.1", { password: "wrong" })).status, 401)
  assert.equal((await login("10.0.2.1", { password: "wrong" })).status, 429)
  assert.equal((await login("10.0.2.2", { password: "wrong" })).status, 401)
  // a correct legacy login (password + fresh keys) still works from the other IP
  const b64u = (bytes) => Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  const subtle = globalThis.crypto.subtle
  const kdfSalt = b64u(randomBytes(16))
  const pwKey = await subtle.importKey("raw", Buffer.from(ownerPw), "PBKDF2", false, ["deriveBits"])
  const master = await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: Buffer.from(kdfSalt.replace(/-/g, "+").replace(/_/g, "/"), "base64"), iterations: 600_000 }, pwKey, 256)
  const hk = await subtle.importKey("raw", master, "HKDF", false, ["deriveBits", "deriveKey"])
  const authKey = b64u(await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: Buffer.from("sofreh auth v1") }, hk, 256))
  const wrapKey = await subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: Buffer.from("sofreh wrap v1") }, hk, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
  const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])
  const pub = await subtle.exportKey("jwk", kp.publicKey)
  const iv = randomBytes(12)
  const ct = await subtle.encrypt({ name: "AES-GCM", iv }, wrapKey, await subtle.exportKey("pkcs8", kp.privateKey))
  const setup = { kdfSalt, authKey, pubKey: JSON.stringify({ kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y }), wrappedKey: JSON.stringify({ iv: b64u(iv), ct: b64u(ct) }) }
  const good = await login("10.0.2.2", { password: ownerPw, setup })
  assert.equal(good.status, 200)
  const setCookie = good.headers.get("set-cookie") ?? ""
  assert.ok(setCookie.startsWith("__Host-sofreh_owner="), "owner cookie is __Host-: " + setCookie)
  assert.ok(setCookie.includes("Max-Age=2592000"), "owner cookie is 30d: " + setCookie)
})
await t("M-2 spoofed x-forwarded-for does not change the rate bucket", async () => {
  const hit = (ip, xff) => fetch(BASE + "/api/sofreh/" + LEGACY + "/items", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": ip, "x-forwarded-for": xff }, body: "{}" })
  for (let i = 0; i < 20; i++) assert.notEqual((await hit("10.0.3.1", "9.9.9." + i)).status, 429)
  assert.equal((await hit("10.0.3.1", "9.9.9.99")).status, 429)
  assert.notEqual((await hit("10.0.3.2", "9.9.9.99")).status, 429)
})

// ── L-6, L-3 admin, M-4, L-4, L-7, L-5, L-1 ───────────────────
await t("L-6 unknown sofreh is 404 on owner-login GET and POST", async () => {
  const g = await fetch(BASE + "/api/sofreh/nope123/owner/login")
  assert.equal(g.status, 404)
  const p = await fetch(BASE + "/api/sofreh/nope123/owner/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: "x" }) })
  assert.equal(p.status, 404)
})
const adminLogin = await fetch(BASE + "/api/admin/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug: ADMIN_PATH, password: ADMIN_PASSWORD }) })
assert.equal(adminLogin.status, 200)
const adminCookie = (adminLogin.headers.get("set-cookie") ?? "").split(";")[0]
await t("L-3 admin cookie is __Host- with 7d max-age", async () => {
  const setCookie = adminLogin.headers.get("set-cookie") ?? ""
  assert.ok(setCookie.startsWith("__Host-sofreh_admin="), "admin cookie is __Host-: " + setCookie)
  assert.ok(setCookie.includes("Max-Age=604800"), "admin cookie is 7d: " + setCookie)
})
await t("M-4 admin search is rate limited", async () => {
  let limited = false
  for (let i = 0; i < 130; i++) {
    const r = await fetch(BASE + "/api/admin/search?q=&filter=all", { headers: { cookie: adminCookie, "x-real-ip": "10.0.4.1" } })
    if (r.status === 429) { limited = true; break }
    assert.equal(r.status, 200)
  }
  assert.equal(limited, true)
})
await t("M-4 admin hourly/more/hour answer 200 with the session", async () => {
  for (const p of ["/api/admin/hourly?scope=today", "/api/admin/more?kind=items", "/api/admin/hour?scope=today&hour=12"]) {
    const r = await fetch(BASE + p, { headers: { cookie: adminCookie, "x-real-ip": "10.0.4.2" } })
    assert.equal(r.status, 200, p)
  }
})
await t("L-4 file route is 401-first for existing items, 404 for missing", async () => {
  const anon = await fetch(BASE + "/api/item/" + reportedItem + "/file")
  assert.equal(anon.status, 401)
  const missing = await fetch(BASE + "/api/item/" + randomBytes(12).toString("hex") + "/file")
  assert.equal(missing.status, 404)
  const anonAudio = await fetch(BASE + "/api/item/" + reportedItem + "/audio")
  assert.equal(anonAudio.status, 401)
})
await t("L-7 filename quote and percent are percent-encoded", async () => {
  // place a real file named a'b%c.txt, then download it as the owner
  const form = new FormData()
  form.set("kind", "tea"); form.set("x", "0.5"); form.set("y", "0.5"); form.set("guest", "l7guest"); form.set("message", "hi")
  form.set("file", new Blob(["hello"], { type: "text/plain" }), "a'b%c.txt")
  const placed = await fetch(BASE + "/api/sofreh/" + FILE_GROUP + "/items", { method: "POST", headers: { "x-real-ip": "10.0.4.9" }, body: form })
  assert.equal(placed.status, 200)
  const { id: itemId } = await placed.json()
  // owner session seeded directly, like the E2E one above
  const fgToken = randomBytes(32).toString("base64url")
  db.prepare("INSERT INTO session (token_hash, sofreh_id, expires_at) VALUES (?, ?, ?)").run(
    createHash("sha256").update(fgToken).digest("hex"), FILE_GROUP, Date.now() + 3600_000,
  )
  const cookie = "__Host-sofreh_owner=" + encodeURIComponent(fgToken)
  const r = await fetch(BASE + "/api/item/" + itemId + "/file", { headers: { cookie, "x-real-ip": "10.0.4.9" } })
  assert.equal(r.status, 200)
  const cd = r.headers.get("content-disposition") ?? ""
  assert.ok(cd.includes("a%27b%25c.txt"), "disposition encodes ' and %: " + cd)
  assert.ok(!cd.includes("'b"), "no raw quote in disposition: " + cd)
})
await t("L-5 corrupt enc does not 500 the owner view", async () => {
  const r = await fetch(BASE + "/api/sofreh/" + E2E + "/owner", { headers: { cookie: ownerCookie } })
  assert.equal(r.status, 200)
  const data = await r.json()
  assert.equal(data.pages[0].items[0].enc, null)
})
await t("L-1 HSTS and COOP headers are present", async () => {
  const r = await fetch(BASE + "/")
  assert.equal(r.headers.get("strict-transport-security"), "max-age=63072000; includeSubDomains; preload")
  assert.equal(r.headers.get("cross-origin-opener-policy"), "same-origin")
  assert.equal(r.status, 200)
})

console.log("security-http-test: " + passed + " passed")
kill()
process.exit(0)
