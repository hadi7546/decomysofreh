// HTTP tests for the merged admin summary (stats folded in) and the
// S3-aware storage numbers, against a real production build on temp
// DATA_DIRs with a mock S3. Run after `npm run build` with:
//   node scripts/admin-summary-test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, openSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

const SLUG = "test-admin-path-1234"
const TOKEN = "test-admin-token"
const fa = (n) => n.toLocaleString("fa-IR")

let passed = 0
const t = async (name, fn) => {
  await fn()
  passed++
  console.log("ok", name)
}

function startServer(port, extraEnv = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "yalda-admin-summary-"))
  const log = openSync(`/tmp/admin-summary-server-${port}.log`, "w")
  const server = spawn("./node_modules/.bin/next", ["start", "-p", String(port)], {
    env: { ...process.env, DATA_DIR: dataDir, SITE_URL: "http://127.0.0.1:" + port, ADMIN_PATH: SLUG, ...extraEnv },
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

function seed(dataDir) {
  const db = new DatabaseSync(join(dataDir, "sofreh.db"))
  const now = Date.now()
  const sofreh = db.prepare(
    "INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, group_id, page, pub_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)",
  )
  sofreh.run("s".repeat(24), "00".repeat(16), "00".repeat(32), "تارا", "upload", "a".repeat(32) + ".webp", now, "s".repeat(24), "pk")
  sofreh.run("t".repeat(24), "00".repeat(16), "00".repeat(32), "سارا", "toranj", null, now, "t".repeat(24), "pk")
  const item = db.prepare(
    "INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, guest_hash, file_stored, file_size, audio_stored, created_at) VALUES (?, ?, 'pomegranate', 0.5, 0.5, ?, '', ?, ?, ?, ?, ?)",
  )
  item.run("i".repeat(24), "s".repeat(24), "مهمون۱", "gh1", null, null, "a".repeat(32), now)
  item.run("j".repeat(24), "s".repeat(24), "مهمون۲", "gh2", "f".repeat(32), 2048, null, now)
  db.prepare("INSERT INTO admin_session (token_hash, expires_at) VALUES (?, ?)").run(
    createHash("sha256").update(TOKEN).digest("hex"),
    now + 3600_000,
  )
  db.close()
}

const cookie = { Cookie: `__Host-sofreh_admin=${TOKEN}` }

// Mock S3: ListObjectsV2 only. uploads/ is paginated (token needs URI
// encoding), a folder-marker key must not be counted.
const OBJECTS = {
  "yalda-uploads/uploads/": [
    ["yalda-uploads/uploads/", 0],
    ["yalda-uploads/uploads/" + "a".repeat(32) + ".webp", 100_000],
    ["yalda-uploads/uploads/" + "b".repeat(32) + ".webp", 200_000],
    ["yalda-uploads/uploads/" + "c".repeat(32) + ".webp", 300_000],
  ],
  "yalda-uploads/audio/": [
    ["yalda-uploads/audio/" + "a".repeat(32), 50_000],
    ["yalda-uploads/audio/" + "b".repeat(32), 70_000],
  ],
  "yalda-uploads/files/": [["yalda-uploads/files/" + "f".repeat(32), 2048]],
}
let listCalls = 0
const s3 = createServer((req, res) => {
  const url = new URL(req.url, "http://x")
  const prefix = url.searchParams.get("prefix")
  assert.equal(url.searchParams.get("list-type"), "2")
  assert.ok(req.headers.authorization?.startsWith("AWS4-HMAC-SHA256 Credential=test-access/"), "signed request")
  listCalls++
  const all = OBJECTS[prefix] ?? []
  const token = url.searchParams.get("continuation-token")
  let page = all
  let truncated = false
  if (prefix === "yalda-uploads/uploads/" && !token) {
    page = all.slice(0, 2)
    truncated = true
  } else if (token) {
    assert.equal(token, "tok+en/1=", "continuation token round-trips")
    page = all.slice(2)
  }
  const contents = page.map(([k, s]) => `<Contents><Key>${k}</Key><Size>${s}</Size></Contents>`).join("")
  res.writeHead(200, { "Content-Type": "application/xml" })
  res.end(
    `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">` +
      `<Name>test-bucket</Name><Prefix>${prefix}</Prefix><IsTruncated>${truncated}</IsTruncated>` +
      (truncated ? `<NextContinuationToken>tok+en/1=</NextContinuationToken>` : "") +
      contents +
      `</ListBucketResult>`,
  )
})
await new Promise((r) => s3.listen(3764, "127.0.0.1", r))

const s3Env = { S3_ENDPOINT: "http://127.0.0.1:3764", S3_BUCKET: "test-bucket", S3_ACCESS_KEY: "test-access", S3_SECRET_KEY: "test-secret" }

{
  const { server, dataDir, base } = startServer(3762, s3Env)
  try {
    await waitUp(base, dataDir)
    seed(dataDir)

    await t("summary shows merged stats with S3 storage numbers", async () => {
      const r = await fetch(`${base}/${SLUG}`, { headers: cookie })
      assert.equal(r.status, 200)
      const html = await r.text()
      for (const s of ["خلاصه", "آمار کلی", "نمودار فعالیت", "نوع چیدنی‌ها", "طرح سفره‌ها", "پرشورترین سفره‌ها", "پرفعال‌ترین مهمون‌ها", "مرجع سفره‌های جدید", "از سفره‌ی دیگه", "مستقیم", "آخرین چیدنی‌ها", "فضای ذخیره‌سازی", "عکس‌های سفره", "پیام‌های صوتی", "فایل‌های ضمیمه"]) assert.ok(html.includes(s), s)
      const tickBlock = html.match(/data-y-ticks[^>]*>(.*?)<\/div>/s)?.[1] ?? ""
      const tickLabels = [...tickBlock.matchAll(/>([۰-۹,٬]+)<\/span>/g)].map((m) => m[1])
      assert.deepEqual(tickLabels, [fa(0), fa(10)], "small-peak y ticks subdivide to 0/10")
      assert.ok(html.includes(fa(3) + " عکس"), "3 photos (folder marker excluded, pagination followed)")
      assert.ok(html.includes(fa(586) + " کیلوبایت"), "photo bytes 600000")
      assert.ok(html.includes(fa(2) + " پیام"), "2 voice notes")
      assert.ok(html.includes(fa(117) + " کیلوبایت"), "audio bytes 120000")
      assert.ok(html.includes(fa(1) + " فایل"), "1 attachment")
      assert.ok(html.includes(fa(2) + " کیلوبایت"), "file bytes 2048")
      assert.ok(!html.includes(`/${SLUG}/stats`), "no stats link in nav")
    })

    await t("storage listing is cached across summary loads", async () => {
      const before = listCalls
      const r = await fetch(`${base}/${SLUG}`, { headers: cookie })
      assert.equal(r.status, 200)
      await r.text()
      assert.equal(listCalls, before, "no new S3 listing within the cache window")
    })

    await t("stats route redirects to summary when signed in", async () => {
      const r = await fetch(`${base}/${SLUG}/stats`, { headers: cookie, redirect: "manual" })
      assert.ok([307, 308].includes(r.status), "redirect status " + r.status)
      assert.ok((r.headers.get("location") ?? "").endsWith(`/${SLUG}`), "location is summary")
    })

    await t("auth behavior unchanged: login without session, 404 on wrong slug", async () => {
      const login = await fetch(`${base}/${SLUG}/stats`)
      assert.equal(login.status, 200)
      assert.ok((await login.text()).includes("ورود مدیر"))
      const loginSummary = await fetch(`${base}/${SLUG}`)
      assert.ok((await loginSummary.text()).includes("ورود مدیر"))
      assert.equal((await fetch(`${base}/wrong-slug-wrong-slug/stats`, { headers: cookie })).status, 404)
      assert.equal((await fetch(`${base}/wrong-slug-wrong-slug`, { headers: cookie })).status, 404)
    })
  } finally {
    server.kill()
  }
}

{
  // S3 configured but unreachable: numbers come from the local dirs instead.
  const { server, dataDir, base } = startServer(3763, { ...s3Env, S3_ENDPOINT: "http://127.0.0.1:9" })
  try {
    await waitUp(base, dataDir)
    seed(dataDir)
    for (const [dir, files] of [
      ["uploads", [1000, 2000]],
      ["audio", [3000]],
      ["files", [4000]],
    ]) {
      mkdirSync(join(dataDir, dir), { recursive: true })
      files.forEach((size, i) => writeFileSync(join(dataDir, dir, `f${i}`), "x".repeat(size)))
    }
    await t("S3 down: local dir fallback, page not stalled", async () => {
      const t0 = Date.now()
      const r = await fetch(`${base}/${SLUG}`, { headers: cookie })
      assert.equal(r.status, 200)
      const html = await r.text()
      assert.ok(Date.now() - t0 < 6000, "summary responded promptly")
      assert.ok(html.includes(fa(2) + " عکس"), "2 local photos")
      assert.ok(html.includes(fa(1) + " پیام"), "1 local voice note")
      assert.ok(html.includes(fa(1) + " فایل"), "1 local attachment")
    })
  } finally {
    server.kill()
  }
}

s3.close()
console.log(`\n${passed} admin-summary tests passed`)
