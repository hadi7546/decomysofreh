// HTTP tests for the pre-rendered design images (/api/design/[key]?w=):
// picker thumbnails and board backgrounds are WebP rendered server-side from
// the carpet SVG instead of inline SVG on the phone.
// Run after `npm run build` with: node scripts/design-image-test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdtempSync, openSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

let passed = 0
const t = async (name, fn) => {
  await fn()
  passed++
  console.log("ok", name)
}

const PORT = 3822
const BASE = "http://127.0.0.1:" + PORT
const dataDir = mkdtempSync(join(tmpdir(), "yalda-design-image-"))
const log = openSync(`/tmp/design-image-server-${PORT}.log`, "w")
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

const DESIGNS = ["toranj", "kashan", "qashqai", "termeh", "gelim", "lori", "balochi", "golvani"]

try {
  await waitUp()

  await t("thumbnail is webp with strong cache headers", async () => {
    const r = await fetch(BASE + "/api/design/golvani?w=240")
    assert.equal(r.status, 200)
    assert.equal(r.headers.get("content-type"), "image/webp")
    assert.match(r.headers.get("cache-control") ?? "", /public, max-age=86400, stale-while-revalidate/)
    const body = Buffer.from(await r.arrayBuffer())
    assert.equal(body.subarray(0, 4).toString(), "RIFF")
    assert.equal(body.subarray(8, 12).toString(), "WEBP")
  })

  await t("board sizes render, default width is board size", async () => {
    for (const q of ["?w=540", "?w=1080", ""]) {
      const r = await fetch(BASE + "/api/design/toranj" + q)
      assert.equal(r.status, 200, q)
      assert.equal(r.headers.get("content-type"), "image/webp")
      await r.arrayBuffer()
    }
  })

  await t("every design renders at thumb and board size", async () => {
    for (const d of DESIGNS) {
      for (const w of [240, 1080]) {
        const r = await fetch(BASE + "/api/design/" + d + "?w=" + w)
        assert.equal(r.status, 200, d + " w=" + w)
        const body = await r.arrayBuffer()
        console.log("  ", d, w, Math.round(body.byteLength / 102.4) / 10 + "KB")
        assert.ok(body.byteLength > 1000)
      }
    }
  })

  await t("unknown design 404s, unknown width 400s", async () => {
    assert.equal((await fetch(BASE + "/api/design/nope?w=240")).status, 404)
    assert.equal((await fetch(BASE + "/api/design/toranj?w=999")).status, 400)
    assert.equal((await fetch(BASE + "/api/design/toranj?w=abc")).status, 400)
  })

  await t("home board is an image, not inline carpet svg", async () => {
    const html = await (await fetch(BASE + "/")).text()
    assert.ok(html.includes("/api/design/toranj?w=1080"), "board img missing")
    assert.ok(!html.includes("feTurbulence"), "carpet svg still inline")
  })

  console.log(passed + "/" + passed + " passed")
} finally {
  server.kill()
}
