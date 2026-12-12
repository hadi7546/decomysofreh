// HTTP tests for the Umami section of the admin dashboard: a mock Umami
// serves the share-token flow and stats endpoints; the app must proxy them
// through /api/admin/umami (admin-only, 404 unauthenticated), shape the
// series with filled buckets, and degrade to data:null when Umami is down.
// Run after `npm run build` with: node scripts/umami-admin-test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, openSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

const SLUG = "test-admin-path-1234"
const TOKEN = "test-admin-token"
const PORT = 3831
const MOCK_PORT = 3832
const BASE = "http://127.0.0.1:" + PORT
const WID = "test-website-id"

let passed = 0
const t = async (name, fn) => {
  await fn()
  passed++
  console.log("ok", name)
}

// ── Mock Umami ──────────────────────────────────────────────
let shareHits = 0
let statsHits = 0
const mock = createServer((req, res) => {
  const url = new URL(req.url, "http://x")
  const json = (body, status = 200) => {
    res.writeHead(status, { "content-type": "application/json" })
    res.end(JSON.stringify(body))
  }
  if (url.pathname === "/api/share/test-slug") {
    shareHits++
    return json({ shareId: "s1", shareType: 1, parameters: {}, websiteId: WID, token: "mock-token" })
  }
  if (req.headers["x-umami-share-token"] !== "mock-token" || !req.headers["x-umami-share-context"]) {
    return json({ error: { message: "Unauthorized" } }, 401)
  }
  const p = url.pathname.replace(`/api/websites/${WID}`, "")
  if (p === "/stats") {
    statsHits++
    return json({
      pageviews: 1000, visitors: 400, visits: 450, bounces: 90, totaltime: 45000,
      comparison: { pageviews: 800, visitors: 320, visits: 360, bounces: 108, totaltime: 28800 },
    })
  }
  if (p === "/pageviews") {
    const unit = url.searchParams.get("unit")
    // One sparse bucket; the app must fill the rest with zeros.
    const start = Number(url.searchParams.get("startAt"))
    const d = new Date(start + 3.5 * 3600_000)
    const x = d.toISOString().slice(0, 10) + (unit === "hour" ? " 05:00:00" : " 00:00:00")
    return json({ pageviews: [{ x, y: 42 }], sessions: [{ x, y: 17 }] })
  }
  if (p === "/metrics") {
    const type = url.searchParams.get("type")
    const rows = {
      path: [{ x: "/", y: 200 }, { x: "/about", y: 50 }],
      referrer: [{ x: "org.telegram.messenger", y: 120 }],
      device: [{ x: "mobile", y: 350 }, { x: "laptop", y: 50 }],
      browser: [{ x: "chrome", y: 300 }],
      country: [{ x: "IR", y: 390 }],
    }
    return json(rows[type] ?? [])
  }
  if (p === "/active") return json({ visitors: 12 })
  return json({ error: "not found" }, 404)
})
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r))

// ── App ─────────────────────────────────────────────────────
const dataDir = mkdtempSync(join(tmpdir(), "yalda-umami-"))
const log = openSync(`/tmp/umami-server-${PORT}.log`, "w")
const server = spawn("./node_modules/.bin/next", ["start", "-p", String(PORT)], {
  env: {
    ...process.env,
    DATA_DIR: dataDir,
    SITE_URL: BASE,
    ADMIN_PATH: SLUG,
    UMAMI_URL: "http://127.0.0.1:" + MOCK_PORT,
    UMAMI_WEBSITE_ID: WID,
    UMAMI_SHARE_SLUG: "test-slug",
  },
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

try {
  await waitUp()
  await fetch(BASE + "/api/admin/umami", { headers: { Cookie: "__Host-sofreh_admin=warmup" } }) // initializes the DB schema
  // Seed an admin session directly, like the other admin tests.
  const db = new DatabaseSync(join(dataDir, "sofreh.db"))
  db.prepare("INSERT INTO admin_session (token_hash, expires_at) VALUES (?, ?)").run(
    createHash("sha256").update(TOKEN).digest("hex"),
    Date.now() + 3600_000,
  )
  db.close()
  const auth = { Cookie: `__Host-sofreh_admin=${TOKEN}` }

  await t("unauthenticated gets 404", async () => {
    const r = await fetch(BASE + "/api/admin/umami?range=today")
    assert.equal(r.status, 404)
  })

  await t("today stats shaped with deltas and filled hourly buckets", async () => {
    const r = await fetch(BASE + "/api/admin/umami?range=today", { headers: auth })
    assert.equal(r.status, 200)
    const { data } = await r.json()
    assert.equal(data.visitors, 400)
    assert.equal(data.pageviews, 1000)
    assert.equal(data.bounceRate, 20)
    assert.equal(data.avgTime, 100)
    assert.equal(data.prev.visitors, 320)
    assert.equal(data.prev.bounceRate, 30)
    assert.equal(data.active, 12)
    assert.equal(data.pages[0].x, "/")
    assert.equal(data.countries[0].x, "IR")
    assert.ok(data.series.length >= 1 && data.series.length <= 24)
    assert.ok(data.series.every((p) => typeof p.t === "number"))
  })

  await t("7d series has 7 daily buckets", async () => {
    const r = await fetch(BASE + "/api/admin/umami?range=7", { headers: auth })
    const { data } = await r.json()
    assert.equal(data.series.length, 7)
  })

  await t("invalid range falls back to today", async () => {
    const r = await fetch(BASE + "/api/admin/umami?range=99", { headers: auth })
    const { data } = await r.json()
    assert.equal(data.range, "today")
  })

  await t("repeat call served from 60s cache", async () => {
    const before = statsHits
    await fetch(BASE + "/api/admin/umami?range=today", { headers: auth })
    assert.equal(statsHits, before)
  })

  await t("share token minted once and reused", async () => {
    assert.equal(shareHits, 1)
  })

  await t("traffic page renders the section, summary only links to it", async () => {
    const r = await fetch(`${BASE}/${SLUG}/traffic`, { headers: auth })
    assert.equal(r.status, 200)
    const html = await r.text()
    assert.ok(html.includes("آمار بازدید"))
    assert.ok(html.includes("داشبورد کامل"))
    const summary = await (await fetch(`${BASE}/${SLUG}`, { headers: auth })).text()
    assert.ok(summary.includes("آمار بازدید سایت"))
    assert.ok(!summary.includes("داشبورد کامل"))
    const anon = await fetch(`${BASE}/${SLUG}/traffic`)
    assert.ok(!(await anon.text()).includes("داشبورد کامل"))
  })

  await t("umami down degrades to data:null, dashboard still 200", async () => {
    await new Promise((r) => mock.close(r))
    // 30d range is uncached, so it must hit the dead mock and fail soft.
    const r = await fetch(BASE + "/api/admin/umami?range=30", { headers: auth })
    assert.equal(r.status, 200)
    const { data } = await r.json()
    assert.equal(data, null)
    const page = await fetch(`${BASE}/${SLUG}`, { headers: auth })
    assert.equal(page.status, 200)
  })

  console.log(`\n${passed}/8 passed`)
} finally {
  server.kill("SIGKILL")
  mock.close()
}
