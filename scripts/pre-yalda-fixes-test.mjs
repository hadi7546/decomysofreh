// Pre-Yalda review fixes: multipart permission before body read, async
// scrypt + login-attempt reservation, bounded OG board-image cache,
// Umami proxy without cookies, file/audio capacity race.
// Run after `npm run build` with: node scripts/pre-yalda-fixes-test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createHash, randomBytes, scryptSync } from "node:crypto"
import { mkdtempSync, openSync } from "node:fs"
import { createServer, request as httpRequest } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

const PORT = 3847
const MOCK_PORT = 3848
const BASE = "http://127.0.0.1:" + PORT
const ADMIN_SLUG = "test-admin-slug-0123456789"
const ADMIN_PW = "admin-test-password"
const adminSalt = randomBytes(16)
const adminHash = "scrypt$" + adminSalt.toString("hex") + "$" + scryptSync(ADMIN_PW, adminSalt, 32).toString("hex")

let passed = 0
const t = async (name, fn) => {
  await fn()
  passed++
  console.log("ok", name)
}

// Mock Umami: records what headers actually arrive.
const mockSeen = []
const mock = createServer((req, res) => {
  let body = ""
  req.on("data", (c) => (body += c))
  req.on("end", () => {
    mockSeen.push({ url: req.url, headers: req.headers, body })
    if (req.url === "/script.js") {
      res.writeHead(200, { "content-type": "application/javascript" })
      res.end("/* mock tracker */")
    } else {
      res.writeHead(200, { "content-type": "application/json", "set-cookie": "umami=should-not-pass" })
      res.end('{"ok":true}')
    }
  })
})
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r))

const dataDir = mkdtempSync(join(tmpdir(), "yalda-pre-yalda-"))
const log = openSync(`/tmp/pre-yalda-server-${PORT}.log`, "w")
const server = spawn("./node_modules/.bin/next", ["start", "-p", String(PORT)], {
  env: {
    ...process.env,
    DATA_DIR: dataDir,
    SITE_URL: BASE,
    UMAMI_URL: "http://127.0.0.1:" + MOCK_PORT,
    ADMIN_PATH: ADMIN_SLUG,
    ADMIN_PASSWORD_HASH: adminHash,
  },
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

const db = () => new DatabaseSync(join(dataDir, "sofreh.db"))
const guestCookie = () => "sofreh_guest=" + randomBytes(24).toString("base64url")

try {
  await waitUp()

  // Seed an E2E sofreh through the API (async-scrypt creation path).
  const keys = await makeKeys("owner-password-123")
  const createForm = new FormData()
  createForm.set("name", "تارا")
  createForm.set("design", "toranj")
  for (const [k, v] of Object.entries(keys)) createForm.set(k, v)
  const created = await fetch(BASE + "/api/sofreh", { method: "POST", body: createForm })
  assert.equal(created.status, 200)
  const sofrehId = (await created.json()).id
  assert.ok(sofrehId)

  await t("existing owner hash verifies via async scrypt (correct login)", async () => {
    const r = await fetch(BASE + "/api/sofreh/" + sofrehId + "/owner/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": "10.9.0.1" },
      body: JSON.stringify({ authKey: keys.authKey }),
    })
    assert.equal(r.status, 200)
  })

  await t("legacy scryptSync hash still verifies and migrates", async () => {
    const legacyId = randomBytes(12).toString("base64url")
    const salt = randomBytes(16)
    const conn = db()
    conn
      .prepare("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, group_id, page) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 0)")
      .run(legacyId, salt.toString("hex"), scryptSync("legacy-pw-123", salt, 32).toString("hex"), "قدیمی", "toranj", Date.now(), legacyId)
    conn.close()
    const setup = await makeKeys("legacy-pw-123")
    const r = await fetch(BASE + "/api/sofreh/" + legacyId + "/owner/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": "10.9.0.2" },
      body: JSON.stringify({ password: "legacy-pw-123", setup }),
    })
    assert.equal(r.status, 200)
  })

  await t("parallel wrong owner logins respect the lock (5x401 then 429)", async () => {
    const wrong = b64u(randomBytes(32))
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        fetch(BASE + "/api/sofreh/" + sofrehId + "/owner/login", {
          method: "POST",
          headers: { "content-type": "application/json", "x-real-ip": "10.9.1.1" },
          body: JSON.stringify({ authKey: wrong }),
        }).then((r) => r.status),
      ),
    )
    assert.equal(results.filter((s) => s === 401).length, 5, JSON.stringify(results))
    assert.equal(results.filter((s) => s === 429).length, 5, JSON.stringify(results))
  })

  await t("parallel wrong admin logins respect the lock; correct login still works from another IP", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        fetch(BASE + "/api/admin/login", {
          method: "POST",
          headers: { "content-type": "application/json", "x-real-ip": "10.9.2.1" },
          body: JSON.stringify({ slug: ADMIN_SLUG, password: "wrong-password" }),
        }).then((r) => r.status),
      ),
    )
    assert.equal(results.filter((s) => s === 401).length, 5, JSON.stringify(results))
    assert.equal(results.filter((s) => s === 429).length, 5, JSON.stringify(results))
    const ok = await fetch(BASE + "/api/admin/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": "10.9.2.2" },
      body: JSON.stringify({ slug: ADMIN_SLUG, password: ADMIN_PW }),
    })
    assert.equal(ok.status, 200)
  })

  await t("unauthorized multipart is rejected before the body is read", async () => {
    // audio off + no file permission on this sofreh => multipart has no
    // legitimate use; the server must answer without consuming the body.
    const conn = db()
    conn.prepare("INSERT INTO settings (key, value) VALUES ('audio_enabled', '0') ON CONFLICT(key) DO UPDATE SET value = '0'").run()
    conn.close()
    const status = await new Promise((resolve, reject) => {
      const req = httpRequest(
        {
          host: "127.0.0.1",
          port: PORT,
          path: "/api/sofreh/" + sofrehId + "/items",
          method: "POST",
          headers: {
            "content-type": "multipart/form-data; boundary=----testboundary",
            "content-length": String(10 * 1024 * 1024),
            "x-real-ip": "10.9.3.1",
          },
        },
        (res) => {
          res.resume()
          res.on("end", () => resolve(res.statusCode))
        },
      )
      req.on("error", reject)
      // send only a sliver, then hold the body open: a server that reads
      // the body first would hang here until the timeout below
      req.write("------testboundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"x.bin\"\r\n\r\n")
      setTimeout(() => reject(new Error("no early response; body was read first")), 5_000)
    })
    assert.equal(status, 400)
    const conn2 = db()
    conn2.prepare("DELETE FROM settings WHERE key = 'audio_enabled'").run()
    conn2.close()
  })

  await t("tracker script and collect proxy forward no Cookie", async () => {
    const t0 = Date.now()
    const script = await fetch(BASE + "/stats/script.js", { headers: { cookie: "__Host-sofreh_owner=secret; sofreh_guest=abc" } })
    const scriptMs = Date.now() - t0
    assert.equal(script.status, 200)
    assert.match(await script.text(), /mock tracker/)
    const send = await fetch(BASE + "/stats/api/send", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: "__Host-sofreh_admin=secret" },
      body: JSON.stringify({ type: "event", payload: { url: "/" } }),
    })
    assert.equal(send.status, 200)
    assert.equal(send.headers.get("set-cookie"), null)
    assert.equal(mockSeen.length, 2)
    for (const seen of mockSeen) assert.equal(seen.headers.cookie, undefined, seen.url + " leaked cookie")
    assert.match(mockSeen[1].body, /"url":"\/"/)
    console.log("  (script proxy latency " + scriptMs + "ms, cached after first fetch)")
    const t1 = Date.now()
    await fetch(BASE + "/stats/script.js")
    console.log("  (cached script latency " + (Date.now() - t1) + "ms)")
    assert.equal(mockSeen.length, 2, "second script fetch should hit the in-process cache")
  })

  await t("bounded cache caps entries and bytes with LRU eviction", async () => {
    const { createJiti } = await import("../node_modules/jiti/lib/jiti.mjs")
    const { dirname, join: pjoin } = await import("node:path")
    const { fileURLToPath } = await import("node:url")
    const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)))
    const jiti = createJiti(pjoin(root, "package.json"), { alias: { "@": pjoin(root, "src") } })
    const { BoundedPromiseCache } = await jiti.import(pjoin(root, "src/lib/bounded-cache.ts"))
    const cache = new BoundedPromiseCache(4, 100)
    for (let i = 0; i < 20; i++) await cache.get("k" + i, async () => "x".repeat(30))
    assert.ok(cache.size <= 4, "size " + cache.size)
    assert.ok(cache.bytes <= 100, "bytes " + cache.bytes)
    // null results are not retained
    await cache.get("null-key", async () => null)
    let loads = 0
    await cache.get("null-key", async () => {
      loads++
      return "y"
    })
    assert.equal(loads, 1)
  })

  // File-capacity race on the file-enabled group: seed 34 items, then fire
  // concurrent file placements from distinct guests.
  const FILE_GROUP = "1ZLq6SgjyZi1mFWH"
  {
    const salt = randomBytes(16)
    const conn = db()
    conn
      .prepare("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, group_id, page) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 0)")
      .run(FILE_GROUP, salt.toString("hex"), scryptSync("pw", salt, 32).toString("hex"), "فایل‌دار", "toranj", Date.now(), FILE_GROUP)
    const ins = conn.prepare(
      "INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, guest_hash, created_at) VALUES (?, ?, 'pomegranate', 0.5, 0.5, 'seed', 'm', ?, ?)",
    )
    for (let i = 0; i < 34; i++) ins.run(randomBytes(12).toString("base64url"), FILE_GROUP, createHash("sha256").update("seed" + i).digest("hex"), Date.now())
    conn.close()
  }
  const filePlacement = (cookie, ip) => {
    const form = new FormData()
    form.set("kind", "pomegranate")
    form.set("x", "0.5")
    form.set("y", "0.5")
    form.set("guest", "مهمان")
    form.set("message", "سلام")
    form.set("website", "")
    form.set("file", new File([randomBytes(64 * 1024)], "gift.bin", { type: "application/octet-stream" }))
    return fetch(BASE + "/api/sofreh/" + FILE_GROUP + "/items", {
      method: "POST",
      headers: { cookie, "x-real-ip": ip },
      body: form,
    })
  }

  await t("concurrent file placements cannot exceed the 35 cap on a page", async () => {
    const results = await Promise.all([0, 1, 2, 3].map((i) => filePlacement(guestCookie(), "10.9.4." + i)))
    for (const r of results) assert.equal(r.status, 200)
    const conn = db()
    const pages = conn
      .prepare("SELECT s.page AS page, COUNT(i.id) AS n FROM sofreh s LEFT JOIN item i ON i.sofreh_id = s.id WHERE s.group_id = ? GROUP BY s.id ORDER BY s.page")
      .all(FILE_GROUP)
    conn.close()
    assert.equal(pages[0].n, 35, JSON.stringify(pages))
    assert.equal(pages.reduce((a, p) => a + p.n, 0), 38)
    assert.ok(pages.every((p) => p.n <= 35))
  })

  await t("concurrent file placements from one guest land exactly once", async () => {
    const cookie = guestCookie()
    const results = await Promise.all([0, 1, 2].map((i) => filePlacement(cookie, "10.9.5." + i)))
    const statuses = results.map((r) => r.status).sort()
    assert.deepEqual(statuses, [200, 409, 409], JSON.stringify(statuses))
    const conn = db()
    const total = conn.prepare("SELECT COUNT(*) AS n FROM item i JOIN sofreh s ON s.id = i.sofreh_id WHERE s.group_id = ?").get(FILE_GROUP).n
    conn.close()
    assert.equal(total, 39)
  })

  console.log("\n" + passed + " passed")
} finally {
  server.kill()
  mock.close()
}
