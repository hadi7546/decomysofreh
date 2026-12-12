// Quick-wins checks from the 2026-12-12 review: photo upload pixel/format
// caps (no OOM, no gif), Umami tracker excluded from /s/[id]/owner, and the
// real 2s in-process cache on GET /api/sofreh/[id]/items (memoized body,
// busted by placement).
// Run after `npm run build` with: node scripts/quick-wins-test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdtempSync, openSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import sharp from "sharp"

const PORT = 3841
const BASE = "http://127.0.0.1:" + PORT

let passed = 0
const t = async (name, fn) => {
  await fn()
  passed++
  console.log("ok", name)
}

const dataDir = mkdtempSync(join(tmpdir(), "yalda-quick-wins-"))
const log = openSync(`/tmp/quick-wins-server-${PORT}.log`, "w")
const server = spawn("./node_modules/.bin/next", ["start", "-p", String(PORT)], {
  env: { ...process.env, DATA_DIR: dataDir, SITE_URL: BASE },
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
async function createWithImage(bytes, type, filename) {
  const form = new FormData()
  form.set("name", "تارا")
  form.set("design", "upload")
  for (const [k, v] of Object.entries(keys)) form.set(k, v)
  form.set("image", new File([bytes], filename, { type }))
  return fetch(BASE + "/api/sofreh", { method: "POST", body: form })
}

const db = () => new DatabaseSync(join(dataDir, "sofreh.db"))

try {
  await waitUp()

  await t("gif upload is rejected with the format error", async () => {
    const gif = await sharp({ create: { width: 60, height: 80, channels: 3, background: "#a33" } }).gif().toBuffer()
    const res = await createWithImage(gif, "image/gif", "x.gif")
    assert.equal(res.status, 400)
    assert.match((await res.json()).error, /JPG، PNG یا WebP/)
  })

  await t("oversized-pixel jpeg is rejected and the server stays up", async () => {
    // 4000x3000 = 12MP in a small file: the old 50MP cap decoded ~48MB+
    const big = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: "#357" } }).jpeg({ quality: 60 }).toBuffer()
    assert.ok(big.length < 2 * 1024 * 1024, "fixture fits the byte cap")
    const res = await createWithImage(big, "image/jpeg", "big.jpg")
    assert.equal(res.status, 400)
    assert.match((await res.json()).error, /خیلی بزرگه/)
    const home = await fetch(BASE + "/")
    assert.equal(home.status, 200)
  })

  await t("normal jpeg upload still works", async () => {
    const jpg = await sharp({ create: { width: 900, height: 1200, channels: 3, background: "#753" } }).jpeg().toBuffer()
    const res = await createWithImage(jpg, "image/jpeg", "ok.jpg")
    assert.equal(res.status, 200)
    assert.ok((await res.json()).id)
  })

  await t("umami tracker paths exclude the owner page", () => {
    const src = readFileSync("src/components/umami.tsx", "utf8")
    const line = src.split("\n").find((l) => l.startsWith("const PUBLIC"))
    const patterns = Function("return " + line.slice(line.indexOf("[")))()
    const tracked = (p) => patterns.some((re) => re.test(p))
    assert.equal(tracked("/"), true)
    assert.equal(tracked("/about"), true)
    assert.equal(tracked("/s/" + "a".repeat(24)), true)
    assert.equal(tracked("/s/" + "a".repeat(24) + "/owner"), false)
    assert.equal(tracked("/s/" + "a".repeat(24) + "/opengraph-image"), false)
  })

  const A = "a".repeat(24)
  await t("items GET is memoized for 2s and busted by placement", async () => {
    const d = db()
    d.prepare("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, group_id, page) VALUES (?, ?, ?, 'تارا', 'toranj', NULL, ?, ?, 0)").run(
      A, "00".repeat(16), "00".repeat(32), Date.now(), A,
    )
    d.prepare("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at) VALUES (?, ?, 'pomegranate', 0.5, 0.5, 'اولی', '', ?)").run("i".repeat(24), A, Date.now())
    d.close()

    const first = await fetch(`${BASE}/api/sofreh/${A}/items`)
    assert.equal(first.status, 200)
    const etag = first.headers.get("etag")
    assert.ok(etag)
    const body1 = await first.text()
    assert.equal(JSON.parse(body1).pages[0].items.length, 1)

    // a direct DB insert is invisible inside the TTL: body is memoized
    const d2 = db()
    d2.prepare("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at) VALUES (?, ?, 'watermelon', 0.2, 0.2, 'دومی', '', ?)").run("j".repeat(24), A, Date.now())
    d2.close()
    const second = await fetch(`${BASE}/api/sofreh/${A}/items`)
    assert.equal(await second.text(), body1)
    const notModified = await fetch(`${BASE}/api/sofreh/${A}/items`, { headers: { "If-None-Match": etag } })
    assert.equal(notModified.status, 304)

    // placement busts the entry: the next poll sees everything
    const place = await fetch(`${BASE}/api/sofreh/${A}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "divan", x: 0.8, y: 0.8, guest: "سومی", message: "یلدا مبارک", website: "" }),
    })
    assert.equal(place.status, 200)
    const third = await fetch(`${BASE}/api/sofreh/${A}/items`)
    const items = JSON.parse(await third.text()).pages[0].items
    assert.equal(items.length, 3)
    assert.notEqual(third.headers.get("etag"), etag)
  })

  console.log(`\nquick-wins: ${passed}/5 passed`)
} finally {
  server.kill("SIGTERM")
}
