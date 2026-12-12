// HTTP tests for the lori, balochi and golvani sofreh designs: real creation through
// POST /api/sofreh, guest page render, and OG image render (which exercises
// the carpetSvg serializer for the new art). Saves OG samples under
// ~/workspace/your_files/yalda-new-designs/ for visual review.
// Run after `npm run build` with: node scripts/new-designs-test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, openSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { randomBytes } from "node:crypto"

const SAMPLES = join(homedir(), "workspace/your_files/yalda-new-designs")
mkdirSync(SAMPLES, { recursive: true })

let passed = 0
const t = async (name, fn) => {
  await fn()
  passed++
  console.log("ok", name)
}

const PORT = 3821
const BASE = "http://127.0.0.1:" + PORT
const dataDir = mkdtempSync(join(tmpdir(), "yalda-new-designs-"))
const log = openSync(`/tmp/new-designs-server-${PORT}.log`, "w")
const server = spawn("./node_modules/.bin/next", ["start", "-p", String(PORT)], {
  env: { ...process.env, DATA_DIR: dataDir, SITE_URL: BASE, UNLOCK_AT: "2026-12-21T18:00:00+03:30" },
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
    256
  )
  const hk = await subtle.importKey("raw", master, "HKDF", false, ["deriveBits", "deriveKey"])
  const authKey = b64u(await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: Buffer.from("sofreh auth v1") }, hk, 256))
  const wrapKey = await subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: Buffer.from("sofreh wrap v1") },
    hk,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  )
  const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])
  const pub = await subtle.exportKey("jwk", kp.publicKey)
  const iv = randomBytes(12)
  const ct = await subtle.encrypt({ name: "AES-GCM", iv }, wrapKey, await subtle.exportKey("pkcs8", kp.privateKey))
  return { kdfSalt, authKey, pubKey: JSON.stringify({ kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y }), wrappedKey: JSON.stringify({ iv: b64u(iv), ct: b64u(ct) }) }
}

async function create(name, design) {
  const keys = await makeKeys("test-password-123")
  const form = new FormData()
  form.set("name", name)
  form.set("design", design)
  for (const [k, v] of Object.entries(keys)) form.set(k, v)
  const res = await fetch(BASE + "/api/sofreh", { method: "POST", body: form })
  return { status: res.status, body: await res.json().catch(() => null) }
}

try {
  await waitUp()
  const ids = {}
  for (const [design, name] of [["lori", "تارا"], ["balochi", "مهر"], ["golvani", "گلناز"]]) {
    await t(`create sofreh with design ${design}`, async () => {
      const { status, body } = await create(name, design)
      assert.equal(status, 200, JSON.stringify(body))
      assert.ok(body.id, "id returned")
      ids[design] = body.id
    })
    await t(`guest page renders for ${design}`, async () => {
      const res = await fetch(`${BASE}/s/${ids[design]}`)
      assert.equal(res.status, 200)
      const html = await res.text()
      assert.ok(html.includes(name), "owner name on guest page")
      assert.ok(html.includes("<svg"), "board svg present")
    })
    await t(`OG image renders for ${design}`, async () => {
      const res = await fetch(`${BASE}/s/${ids[design]}/opengraph-image`)
      assert.equal(res.status, 200)
      assert.match(res.headers.get("content-type") ?? "", /image\/png/)
      const buf = Buffer.from(await res.arrayBuffer())
      assert.ok(buf.length > 10_000, "png has real content: " + buf.length)
      writeFileSync(join(SAMPLES, `og-${design}.png`), buf)
    })
  }
  await t("unknown design still rejected", async () => {
    const { status } = await create("تارا", "bogus-design")
    assert.equal(status, 400)
  })
  console.log(`\n${passed} passed`)
} finally {
  server.kill()
}
