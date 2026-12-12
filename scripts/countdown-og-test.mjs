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
const ROOTBARE = "0a1b2c3d4e5f60718293a4bc"
const PHOTOBARE = "0a1b2c3d4e5f60718293a4bd"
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
    // Bare twins of ROOT and PHOTO (same board, no gifts): pixel baselines
    // proving the placed gifts are what changed on the panel.
    sofreh.run(ROOTBARE, "00".repeat(16), "00".repeat(32), "تارا", "toranj", null, now, ROOTBARE, 0)
    sofreh.run(PHOTOBARE, "00".repeat(16), "00".repeat(32), "سارا", "upload", LOCAL_FILE, now, PHOTOBARE, 0)
    mkdirSync(join(dataDir, "uploads"), { recursive: true })
    writeFileSync(join(dataDir, "uploads", LOCAL_FILE), await fakePhoto(["#4e1016", "#1d0609"]))
    const item = db.prepare(
      "INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, reported, created_at) VALUES (?, ?, ?, ?, ?, ?, '', ?, ?)"
    )
    let n = 0
    const add = (sofrehId, kind, x, y, reported = 0) =>
      item.run("item" + String(++n).padStart(20, "0"), sofrehId, kind, x, y, "مهمون" + n, reported, now + n)
    // Page 1: ten gifts spread over the board, center and top-center left
    // clear so the exclusion checks below can sample those spots.
    add(ROOT, "watermelon", 0.28, 0.16)
    add(ROOT, "pomegranate", 0.68, 0.14)
    add(ROOT, "ajil", 0.48, 0.3)
    add(ROOT, "candle", 0.18, 0.38)
    add(ROOT, "tea", 0.8, 0.36)
    add(ROOT, "divan", 0.34, 0.52)
    add(ROOT, "shirini", 0.66, 0.55)
    add(ROOT, "persimmon", 0.2, 0.68)
    add(ROOT, "basloogh", 0.48, 0.74)
    add(ROOT, "masghati", 0.78, 0.72)
    add(ROOT, "pumpkin", 0.5, 0.08, 1) // reported: must not be drawn
    add(PAGE2, "pumpkin", 0.5, 0.5) // continuation page: must not be drawn
    add(PAGE2, "termeh", 0.5, 0.86)
    // Photo board with six gifts.
    add(PHOTO, "pomegranate", 0.25, 0.18)
    add(PHOTO, "watermelon", 0.72, 0.22)
    add(PHOTO, "candle", 0.5, 0.42)
    add(PHOTO, "ajil", 0.24, 0.62)
    add(PHOTO, "divan", 0.74, 0.66)
    add(PHOTO, "shirini", 0.48, 0.82)
    add(LONGNAME, "bogus-kind", 0.5, 0.5) // unknown art: skipped, never a 500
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

    // The board panel sits at x 64..424, y 75..555 on the 1200x630 card.
    const panel = async (buf) => {
      const { data, info } = await sharp(buf)
        .extract({ left: 64, top: 75, width: 360, height: 480 })
        .raw()
        .toBuffer({ resolveWithObject: true })
      return { data, channels: info.channels }
    }
    const panelDiff = (a, b) => {
      let diff = 0
      for (let i = 0; i < a.data.length; i += a.channels) {
        if (Math.abs(a.data[i] - b.data[i]) > 16 || Math.abs(a.data[i + 1] - b.data[i + 1]) > 16 || Math.abs(a.data[i + 2] - b.data[i + 2]) > 16) diff++
      }
      return diff / (a.data.length / a.channels)
    }
    const panelPixel = (p, fx, fy) => {
      const i = (Math.round(fy * 479) * 360 + Math.round(fx * 359)) * p.channels
      return [p.data[i], p.data[i + 1], p.data[i + 2]]
    }
    const nearPixel = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2)

    let rootPanel, barePanel
    await t("OG image renders for a sofreh with gifts (chain total)", async () => {
      const buf = await png(`${base}/s/${ROOT}/opengraph-image`)
      writeFileSync(join(SAMPLES, "og-with-gifts.png"), buf)
      writeFileSync(join(SAMPLES, "og-with-design.png"), buf)
      writeFileSync(join(SAMPLES, "og-items-design.png"), buf)
      rootPanel = await panel(buf)
      barePanel = await panel(await png(`${base}/s/${ROOTBARE}/opengraph-image`))
    })

    await t("OG panel draws the first page's placed gifts on the design", async () => {
      const diff = panelDiff(rootPanel, barePanel)
      assert.ok(diff > 0.02, "panel barely differs from the bare board: " + diff)
    })

    await t("OG panel excludes reported and continuation-page gifts", async () => {
      // Center holds a page-2 pumpkin, top-center a reported pumpkin; both
      // spots must match the bare board pixel for pixel.
      assert.ok(nearPixel(panelPixel(rootPanel, 0.5, 0.5), panelPixel(barePanel, 0.5, 0.5)), "page-2 gift leaked onto the panel")
      assert.ok(nearPixel(panelPixel(rootPanel, 0.5, 0.08), panelPixel(barePanel, 0.5, 0.08)), "reported gift leaked onto the panel")
    })

    await t("OG image for a continuation-page link still shows page 1", async () => {
      const page2Panel = await panel(await png(`${base}/s/${PAGE2}/opengraph-image`))
      assert.equal(panelDiff(page2Panel, rootPanel), 0, "page-2 link panel differs from page-1 panel")
    })

    await t("OG image features the uploaded photo (local disk)", async () => {
      const buf = await png(`${base}/s/${PHOTO}/opengraph-image`)
      writeFileSync(join(SAMPLES, "og-with-photo.png"), buf)
      writeFileSync(join(SAMPLES, "og-items-photo.png"), buf)
    })

    await t("OG panel draws the placed gifts over the uploaded photo", async () => {
      const photoPanel = await panel(await png(`${base}/s/${PHOTO}/opengraph-image`))
      const barePhotoPanel = await panel(await png(`${base}/s/${PHOTOBARE}/opengraph-image`))
      const diff = panelDiff(photoPanel, barePhotoPanel)
      assert.ok(diff > 0.02, "photo panel barely differs from the bare photo: " + diff)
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

    await t("OG image skips a gift with unknown art instead of erroring", async () => {
      // LONGNAME's only gift has kind 'bogus-kind'; the route must still
      // render (asserted by png() above and again here for clarity).
      await png(`${base}/s/${LONGNAME}/opengraph-image`)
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
