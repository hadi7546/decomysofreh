import assert from "node:assert/strict"
import { withTestAPI } from "./test-api.mjs"

let passed = 0
const t = async (name, fn) => {
  await fn()
  passed++
  console.log("ok", name)
}

const DESIGNS = ["toranj", "kashan", "qashqai", "termeh", "gelim", "lori", "balochi", "golvani"]

await withTestAPI(async (BASE) => {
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

  console.log(passed + " image tests passed")
})
