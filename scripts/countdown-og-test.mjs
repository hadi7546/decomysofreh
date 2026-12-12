// HTTP tests for the home countdown and the per-sofreh OG image, against a
// real production build on temp DATA_DIRs. Run after `npm run build` with:
//   node scripts/countdown-og-test.mjs
// Also saves the generated OG PNGs as samples under
// ~/workspace/your_files/yalda-countdown-og/ for visual review.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, openSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { createServer } from "node:http"
import { DatabaseSync } from "node:sqlite"

import sharp from "sharp"

const SAMPLES = join(homedir(), "workspace/your_files/yalda-countdown-og")
mkdirSync(SAMPLES, { recursive: true })

let passed = 0
const t = async (name, fn) => {
  await fn()
  passed++
  console.log("ok", name)
}

function startServer(port, unlockAt, extraEnv = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "yalda-countdown-og-"))
  const log = openSync(`/tmp/countdown-og-server-${port}.log`, "w")
  const server = spawn("./node_modules/.bin/next", ["start", "-p", String(port)], {
    env: { ...process.env, DATA_DIR: dataDir, SITE_URL: "http://127.0.0.1:" + port, UNLOCK_AT: unlockAt, ...extraEnv },
    stdio: ["ignore", log, log],
  })
  return { server, dataDir, base: "http://127.0.0.1:" + port }
}

async function waitUp(base, dataDir) {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(base + "/")
      if (r.status === 200) break
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  await fetch(base + "/s/nope12345678901234567890").catch(() => {})
  for (let i = 0; i < 60; i++) {
    try {
      const probe = new DatabaseSync(join(dataDir, "sofreh.db"))
      probe.prepare("SELECT id FROM sofreh LIMIT 1").get()
      probe.close()
      return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error("server did not come up")
}

const ROOT = "0a1b2c3d4e5f60718293a4b5"
const PAGE2 = "0a1b2c3d4e5f60718293a4b6"
const EMPTY = "0a1b2c3d4e5f60718293a4b7"
const PHOTO = "0a1b2c3d4e5f60718293a4b8"
const S3ONLY = "0a1b2c3d4e5f60718293a4b9"
const MISSING = "0a1b2c3d4e5f60718293a4ba"
const LONGNAME = "0a1b2c3d4e5f60718293a4bb"
const LOCAL_FILE = "a".repeat(32) + ".webp"
const S3_FILE = "b".repeat(32) + ".webp"
const MISSING_FILE = "c".repeat(32) + ".webp"

// A stand-in uploaded photo (900x1200, like the real resize): warm gradient
// with pomegranate-red and gold shapes, as webp bytes.
async function fakePhoto(hue) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${hue[0]}"/><stop offset="1" stop-color="${hue[1]}"/>
    </linearGradient></defs>
    <rect width="900" height="1200" fill="url(#g)"/>
    <circle cx="450" cy="470" r="230" fill="#b8232f"/>
    <circle cx="375" cy="395" r="70" fill="#e2545c" opacity=".75"/>
    <circle cx="240" cy="820" r="95" fill="#d8343f"/>
    <circle cx="655" cy="855" r="80" fill="#d8343f"/>
    <ellipse cx="450" cy="1040" rx="330" ry="70" fill="#e7b45a" opacity=".55"/>
    <circle cx="150" cy="180" r="26" fill="#f6eddd" opacity=".8"/>
    <circle cx="745" cy="150" r="18" fill="#f6eddd" opacity=".7"/>
  </svg>`
  return sharp(Buffer.from(svg)).webp().toBuffer()
}

// --- future unlock: countdown visible, OG images render ---
{
  // Mock S3: serves only S3_FILE, 404 for everything else, so the local
  // photo exercises the S3-miss -> local-disk fallback and S3ONLY exercises
  // the S3-only read (local copy deleted after mirroring, as in production).
  const s3Photo = await fakePhoto(["#17301f", "#0b1a10"])
  const s3 = createServer((req, res) => {
    if (req.url.includes(S3_FILE)) {
      res.writeHead(200, { "Content-Type": "image/webp" })
      res.end(s3Photo)
    } else {
      res.writeHead(404)
      res.end()
    }
  })
  await new Promise((r) => s3.listen(3754, "127.0.0.1", r))
  const { server, dataDir, base } = startServer(3752, "2027-12-21T18:00:00+03:30", {
    S3_ENDPOINT: "http://127.0.0.1:3754",
    S3_BUCKET: "test-bucket",
    S3_ACCESS_KEY: "test-access",
    S3_SECRET_KEY: "test-secret",
  })
  try {
    await waitUp(base, dataDir)
    const db = new DatabaseSync(join(dataDir, "sofreh.db"))
    const sofreh = db.prepare(
      "INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, group_id, page) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    const now = Date.now()
    sofreh.run(ROOT, "00".repeat(16), "00".repeat(32), "تارا", "toranj", null, now, ROOT, 0)
    sofreh.run(PAGE2, "00".repeat(16), "00".repeat(32), "تارا", "toranj", null, now, ROOT, 1)
    sofreh.run(EMPTY, "00".repeat(16), "00".repeat(32), "مبینا", "qashqai", null, now, EMPTY, 0)
    sofreh.run(PHOTO, "00".repeat(16), "00".repeat(32), "سارا", "upload", LOCAL_FILE, now, PHOTO, 0)
    sofreh.run(S3ONLY, "00".repeat(16), "00".repeat(32), "نیلوفر", "upload", S3_FILE, now, S3ONLY, 0)
    sofreh.run(MISSING, "00".repeat(16), "00".repeat(32), "رها", "upload", MISSING_FILE, now, MISSING, 0)
    sofreh.run(LONGNAME, "00".repeat(16), "00".repeat(32), "محمدحسین عبدالله‌زادهٔ تهرانی", "kashan", null, now, LONGNAME, 0)
    mkdirSync(join(dataDir, "uploads"), { recursive: true })
    writeFileSync(join(dataDir, "uploads", LOCAL_FILE), await fakePhoto(["#4e1016", "#1d0609"]))
    const item = db.prepare(
      "INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, reported, created_at) VALUES (?, ?, 'pomegranate', 0.5, 0.5, ?, '', ?, ?)"
    )
    let n = 0
    const add = (sofrehId, reported) => item.run("item" + String(++n).padStart(20, "0"), sofrehId, "مهمون" + n, reported, now + n)
    add(ROOT, 0); add(ROOT, 0); add(ROOT, 0); add(ROOT, 1) // 3 visible + 1 reported on page 1
    add(PAGE2, 0); add(PAGE2, 0) // 2 more on the continuation page: chain total 5
    add(PHOTO, 0); add(PHOTO, 0); add(PHOTO, 0)
    db.close()

    await t("home shows the countdown before unlock", async () => {
      const html = await (await fetch(base + "/")).text()
      assert.ok(html.includes("تا باز شدن پیام‌ها"), "countdown label missing")
      for (const label of ["روز", "ساعت", "دقیقه", "ثانیه"]) assert.ok(html.includes(label), label + " missing")
    })

    const png = async (url) => {
      const r = await fetch(url)
      assert.equal(r.status, 200, url)
      assert.match(r.headers.get("content-type") ?? "", /image\/png/)
      const buf = Buffer.from(await r.arrayBuffer())
      assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "not a PNG")
      assert.ok(buf.length > 10_000, "PNG suspiciously small: " + buf.length)
      return buf
    }

    await t("OG image renders for a sofreh with gifts (chain total)", async () => {
      const buf = await png(`${base}/s/${ROOT}/opengraph-image`)
      writeFileSync(join(SAMPLES, "og-with-gifts.png"), buf)
      writeFileSync(join(SAMPLES, "og-with-design.png"), buf)
    })

    await t("OG image features the uploaded photo (local disk)", async () => {
      const buf = await png(`${base}/s/${PHOTO}/opengraph-image`)
      writeFileSync(join(SAMPLES, "og-with-photo.png"), buf)
    })

    await t("OG image features the uploaded photo (S3 only, no local copy)", async () => {
      const buf = await png(`${base}/s/${S3ONLY}/opengraph-image`)
      writeFileSync(join(SAMPLES, "og-photo-s3-only.png"), buf)
    })

    await t("OG image falls back gracefully when the photo is missing", async () => {
      const buf = await png(`${base}/s/${MISSING}/opengraph-image`)
      writeFileSync(join(SAMPLES, "og-missing-photo.png"), buf)
    })

    await t("OG image renders with a long owner name", async () => {
      const buf = await png(`${base}/s/${LONGNAME}/opengraph-image`)
      writeFileSync(join(SAMPLES, "og-long-name.png"), buf)
    })

    await t("OG image renders for an empty sofreh", async () => {
      const buf = await png(`${base}/s/${EMPTY}/opengraph-image`)
      writeFileSync(join(SAMPLES, "og-empty.png"), buf)
    })

    await t("OG image 404s for an unknown sofreh", async () => {
      const r = await fetch(`${base}/s/ffffffffffffffffffffffff/opengraph-image`)
      assert.equal(r.status, 404)
    })

    await t("guest page HTML carries og:image and twitter:image", async () => {
      const html = await (await fetch(`${base}/s/${ROOT}`)).text()
      assert.match(html, /property="og:image"[^>]*opengraph-image/, "og:image meta missing or not the dynamic route")
      assert.match(html, /name="twitter:image"[^>]*opengraph-image/, "twitter:image meta missing or not the dynamic route")
    })
  } finally {
    server.kill("SIGTERM")
    s3.close()
  }
}

// --- past unlock: countdown hidden ---
{
  const { server, dataDir, base } = startServer(3753, "2020-01-01T00:00:00+03:30")
  try {
    await waitUp(base, dataDir)
    await t("home hides the countdown after unlock", async () => {
      const html = await (await fetch(base + "/")).text()
      assert.ok(!html.includes("تا باز شدن پیام‌ها"), "countdown still rendered after unlock")
    })
  } finally {
    server.kill("SIGTERM")
  }
}

console.log(`\n${passed} passed`)
