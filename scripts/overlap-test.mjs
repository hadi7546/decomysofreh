// Tests for overlap management: nearest-free-spot algorithm (unit), server
// nudge on POST/PATCH, simultaneous placements ending non-overlapping, full
// board spilling to a continuation page at the drop point, the live-refresh
// endpoint (hide_names respected, ETag), and unchanged move rate limit.
// Run after `npm run build` with: node scripts/overlap-test.mjs
import assert from "node:assert/strict"
import { spawn, execSync } from "node:child_process"
import { mkdtempSync, openSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { pathToFileURL } from "node:url"

const PORT = 3831
const BASE = "http://127.0.0.1:" + PORT
const MIN_GAP = 0.11
const dist = (a, b) => Math.hypot(a.x - b.x, (a.y - b.y) * (4 / 3))

let passed = 0
const t = async (name, fn) => {
  await fn()
  passed++
  console.log("ok", name)
}

// --- unit: compile the shared algorithm standalone and exercise it ---
const unitDir = mkdtempSync(join(tmpdir(), "yalda-placement-"))
execSync(`./node_modules/.bin/tsc src/lib/placement.ts --outDir ${unitDir} --module nodenext --target es2022 --skipLibCheck`)
const { nearestFreeSpot, overlaps } = await import(pathToFileURL(join(unitDir, "placement.js")))

await t("unit: free drop point is unchanged", () => {
  const s = nearestFreeSpot(0.2, 0.2, [{ x: 0.8, y: 0.8 }])
  assert.deepEqual(s, { x: 0.2, y: 0.2, nudged: false })
})

await t("unit: drop on a gift nudges to just outside the gap", () => {
  const s = nearestFreeSpot(0.5, 0.5, [{ x: 0.5, y: 0.5 }])
  assert.equal(s.nudged, true)
  assert.ok(dist(s, { x: 0.5, y: 0.5 }) >= MIN_GAP - 1e-9, "clear of the gift")
  assert.ok(dist(s, { x: 0.5, y: 0.5 }) < MIN_GAP + 0.03, "but still nearest")
})

await t("unit: slight touching is allowed, stacking is not", () => {
  assert.equal(overlaps(0.5, 0.5, [{ x: 0.62, y: 0.5 }]), false)
  assert.equal(overlaps(0.5, 0.5, [{ x: 0.58, y: 0.5 }]), true)
  // y distances count more: the board is 3:4
  assert.equal(overlaps(0.5, 0.5, [{ x: 0.5, y: 0.5 + 0.09 }]), false)
  assert.equal(overlaps(0.5, 0.5, [{ x: 0.5, y: 0.5 + 0.07 }]), true)
})

await t("unit: nudge stays in bounds at the corner", () => {
  const s = nearestFreeSpot(0.04, 0.04, [{ x: 0.04, y: 0.04 }])
  assert.ok(s.x >= 0.04 && s.x <= 0.96 && s.y >= 0.04 && s.y <= 0.96)
  assert.ok(dist(s, { x: 0.04, y: 0.04 }) >= MIN_GAP - 1e-9)
})

await t("unit: no free spot anywhere falls back to the drop point", () => {
  const dense = []
  for (let x = 0.04; x <= 0.961; x += 0.05) for (let y = 0.04; y <= 0.961; y += 0.0375) dense.push({ x, y })
  const s = nearestFreeSpot(0.5, 0.5, dense)
  assert.deepEqual(s, { x: 0.5, y: 0.5, nudged: false })
})

await t("unit: excluded item (own gift while moving) does not block", () => {
  const s = nearestFreeSpot(0.5, 0.5, [{ id: "me", x: 0.5, y: 0.5 }], "me")
  assert.deepEqual(s, { x: 0.5, y: 0.5, nudged: false })
})

// --- HTTP ---
const dataDir = mkdtempSync(join(tmpdir(), "yalda-overlap-"))
const log = openSync(`/tmp/overlap-server-${PORT}.log`, "w")
const server = spawn("./node_modules/.bin/next", ["start", "-p", String(PORT)], {
  env: { ...process.env, DATA_DIR: dataDir, SITE_URL: BASE },
  stdio: ["ignore", log, log],
})

async function waitUp() {
  for (let i = 0; i < 60; i++) {
    try {
      // an items 404 still opens the DB, so the schema exists before seeding
      const r = await fetch(BASE + "/api/sofreh/" + "z".repeat(24) + "/items")
      if (r.status === 404) return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error("server did not come up")
}

const db = () => new DatabaseSync(join(dataDir, "sofreh.db"))
const A = "a".repeat(24)
const B = "b".repeat(24)

function seedSofreh(id, items) {
  const d = db()
  d.prepare("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, group_id, page) VALUES (?, ?, ?, 'تارا', 'toranj', NULL, ?, ?, 0)").run(
    id, "00".repeat(16), "00".repeat(32), Date.now(), id,
  )
  const ins = d.prepare("INSERT INTO item (id, sofreh_id, kind, x, y, guest, message, created_at) VALUES (?, ?, 'pomegranate', ?, ?, ?, '', ?)")
  items.forEach((it, i) => ins.run(id.slice(0, 20) + String(i).padStart(4, "0"), id, it.x, it.y, it.guest ?? "مهمون", Date.now()))
  d.close()
}

const place = (sofrehId, x, y, guest) =>
  fetch(`${BASE}/api/sofreh/${sofrehId}/items`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "watermelon", x, y, guest, message: "یلدا مبارک", website: "" }),
  })

try {
  await waitUp()
  seedSofreh(A, [{ x: 0.5, y: 0.5, guest: "مهمون‌خاص‌یک" }])

  await t("drop on an occupied spot is nudged server-side and stored there", async () => {
    const res = await place(A, 0.5, 0.5, "دومی")
    assert.equal(res.status, 200)
    const data = await res.json()
    assert.equal(data.nudged, true)
    assert.ok(dist(data, { x: 0.5, y: 0.5 }) >= MIN_GAP - 1e-9)
    const d = db()
    const row = d.prepare("SELECT x, y FROM item WHERE id = ?").get(data.id)
    d.close()
    assert.deepEqual({ x: row.x, y: row.y }, { x: data.x, y: data.y }, "stored coords match response")
  })

  await t("simultaneous placements at the same coords end non-overlapping", async () => {
    const results = await Promise.all([0, 1, 2, 3].map((i) => place(A, 0.2, 0.2, "هم‌زمان" + i)))
    const spots = []
    for (const res of results) {
      assert.equal(res.status, 200)
      spots.push(await res.json())
    }
    for (let i = 0; i < spots.length; i++)
      for (let j = i + 1; j < spots.length; j++)
        assert.ok(dist(spots[i], spots[j]) >= MIN_GAP - 1e-9, `pair ${i}/${j} separated`)
  })

  let moveCookie, moveId
  await t("move onto an occupied spot nudges within the 60s window", async () => {
    const res = await place(A, 0.85, 0.85, "جابه‌جا")
    assert.equal(res.status, 200)
    moveId = (await res.json()).id
    moveCookie = (res.headers.get("set-cookie") ?? "").split(";")[0]
    assert.ok(moveCookie, "guest cookie issued")
    const patch = await fetch(`${BASE}/api/item/${moveId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: moveCookie },
      body: JSON.stringify({ x: 0.5, y: 0.5 }),
    })
    assert.equal(patch.status, 200)
    const spot = await patch.json()
    assert.ok(dist(spot, { x: 0.5, y: 0.5 }) >= MIN_GAP - 1e-9, "moved clear of the occupied spot")
    const d = db()
    const row = d.prepare("SELECT x, y FROM item WHERE id = ?").get(moveId)
    d.close()
    assert.deepEqual({ x: row.x, y: row.y }, spot)
  })

  await t("full board spills to a continuation page at the exact drop point", async () => {
    const grid = []
    for (let i = 0; i < 35; i++) grid.push({ x: 0.1 + (i % 7) * 0.13, y: 0.1 + Math.floor(i / 7) * 0.18 })
    seedSofreh(B, grid)
    const res = await place(B, 0.5, 0.5, "سرریز")
    assert.equal(res.status, 200)
    const data = await res.json()
    assert.notEqual(data.sofrehId, B, "continuation page opened")
    assert.deepEqual({ x: data.x, y: data.y, nudged: data.nudged }, { x: 0.5, y: 0.5, nudged: false })
  })

  await t("refresh endpoint serves positions, respects hide_names, ETag 304s", async () => {
    const res = await fetch(`${BASE}/api/sofreh/${A}/items`)
    assert.equal(res.status, 200)
    const data = await res.json()
    assert.equal(data.pages.length, 1)
    assert.ok(data.pages[0].items.some((i) => i.guest === "مهمون‌خاص‌یک"), "names shown by default")
    const etag = res.headers.get("etag")
    assert.ok(etag)
    const again = await fetch(`${BASE}/api/sofreh/${A}/items`, { headers: { "If-None-Match": etag } })
    assert.equal(again.status, 304)
    const d = db()
    d.prepare("UPDATE sofreh SET hide_names = 1 WHERE id = ?").run(A)
    d.close()
    const hidden = await (await fetch(`${BASE}/api/sofreh/${A}/items`)).json()
    assert.ok(hidden.pages[0].items.every((i) => i.guest === ""), "names blanked while hidden")
    const missing = await fetch(`${BASE}/api/sofreh/${"z".repeat(24)}/items`)
    assert.equal(missing.status, 404)
  })

  await t("move rate limit unchanged (20 per 10 minutes)", async () => {
    let last
    for (let i = 0; i < 20; i++) {
      last = await fetch(`${BASE}/api/item/${"q".repeat(24)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ x: 0.5, y: 0.5 }),
      })
    }
    assert.equal(last.status, 429)
  })

  console.log(`\n${passed} overlap tests passed`)
} finally {
  server.kill()
}
