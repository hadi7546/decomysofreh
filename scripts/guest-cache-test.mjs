// Run inside the standalone image with --network none and an empty /tmp.
// docker run --rm -i --network none IMAGE node --input-type=module < scripts/guest-cache-test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createServer } from "node:http"
import { once } from "node:events"
import { setTimeout as delay } from "node:timers/promises"

const id = "abcde12345abcde12345"
const path = "/s/" + id
let name = "یلدا & Friends"
let language = "fa"
let resolveIp = null
let metaIp = null
let includeName = false
const backend = createServer((req, res) => {
  if (req.url === "/api/username/resolve?username=example") {
    resolveIp = req.headers["x-real-ip"]
    return res.end(JSON.stringify(includeName ? { id, name } : { id }))
  }
  if (name && req.url === "/api/sofreh/" + id + "/meta") {
    metaIp = req.headers["x-real-ip"]
    return res.end(JSON.stringify({ id, name, language }))
  }
  res.writeHead(404).end("{}")
})
backend.listen(0, "127.0.0.1")
await once(backend, "listening")
const port = process.env.TEST_PORT ?? "3000"
const base = "http://127.0.0.1:" + port
const server = spawn(process.execPath, ["server.js"], {
  stdio: "inherit",
  env: { ...process.env, HOSTNAME: process.env.TEST_BIND || "0.0.0.0", PORT: port, BACKEND_URL: "http://127.0.0.1:" + backend.address().port },
})
function previewURL(html) {
  const og = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1]
  const twitter = html.match(/<meta name="twitter:image" content="([^"]+)"/)?.[1]
  assert.ok(og, "missing Open Graph image")
  assert.equal(og, twitter)
  const url = new URL(og)
  assert.equal(url.pathname, path + "/opengraph-image")
  assert.ok(url.searchParams.get("v"), "missing preview cache version")
  return og
}

async function visit(url, title, hit = false, headers) {
  const res = await fetch(base + url, { headers })
  assert.equal(res.status, 200)
  assert.match(res.headers.get("cache-control"), /no-store/)
  if (hit && !process.env.TEST_BIND) assert.equal(res.headers.get("x-nextjs-cache"), "HIT")
  const html = await res.text()
  assert.ok(html.includes("<title>سفره‌ی یلدای " + title + "</title>"))
  return previewURL(html)
}
try {
  let ready = null
  for (let i = 0; i < 50 && !ready?.ok; i++) {
    ready = await fetch(base + "/frontend-version").catch(() => null)
    if (!ready?.ok) await delay(100)
  }
  assert.ok(ready?.ok, "frontend did not become ready")
  await visit(path, "یلدا &amp; Friends")
  await visit(path + "?ref=example", "یلدا &amp; Friends", true)
  // The visitor IP must reach the backend, or its per-IP rate limit on
  // username resolution collapses into one bucket for everyone.
  await visit("/@example", "یلدا &amp; Friends", true, { "x-real-ip": "203.0.113.7" })
  assert.equal(resolveIp, "203.0.113.7")
  assert.equal(metaIp, "203.0.113.7")
  if (!process.env.TEST_BIND) {
    includeName = true
    metaIp = null
    await visit("/@example", "یلدا &amp; Friends", true, { "x-real-ip": "203.0.113.8" })
    assert.equal(resolveIp, "203.0.113.8")
    assert.equal(metaIp, null)
  }
  // Client-side navigation asks for the RSC payload; it must arrive
  // (through Next's redirect) from the same cached shell.
  const rsc = await fetch(base + path, { headers: { RSC: "1", "Next-Router-Prefetch": "1" } })
  assert.equal(rsc.status, 200)
  assert.match(rsc.headers.get("content-type"), /text\/x-component/)
  if (!process.env.TEST_BIND) assert.equal(rsc.headers.get("x-nextjs-cache"), "HIT")
  await rsc.text()
  name = "Renamed"
  await visit(path, name)
  const persianImage = await visit(path, name, true)
  // Owner switched the sofreh to English: title follows, shell re-caches.
  language = "en"
  const enRes = await fetch(base + path)
  assert.equal(enRes.status, 200)
  const english = await enRes.text()
  assert.notEqual(previewURL(english), persianImage)
  assert.match(english, /<title>Renamed(?:'|&#x27;)s Yalda sofreh<\/title>/)
  name = null
  assert.equal((await fetch(base + path)).status, 404)
  assert.equal((await fetch(base + path + "/render/nZm9v")).status, 404)
  assert.equal((await fetch(base + path + "/%72ender/nZm9v")).status, 404)
} finally {
  server.kill()
  backend.close()
}
