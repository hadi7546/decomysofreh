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
const backend = createServer((req, res) => {
  if (req.url === "/api/username/resolve?username=example") return res.end(JSON.stringify({ id }))
  if (name && req.url === "/api/sofreh/" + id + "/meta") return res.end(JSON.stringify({ id, name }))
  res.writeHead(404).end("{}")
})
backend.listen(3748, "127.0.0.1")
await once(backend, "listening")
const base = "http://127.0.0.1:3000"
const server = spawn(process.execPath, ["server.js"], {
  stdio: "inherit",
  env: { ...process.env, HOSTNAME: process.env.TEST_BIND || "0.0.0.0", BACKEND_URL: "http://127.0.0.1:3748" },
})
async function visit(url, title, hit = false) {
  const res = await fetch(base + url)
  assert.equal(res.status, 200)
  assert.match(res.headers.get("cache-control"), /no-store/)
  if (hit && !process.env.TEST_BIND) assert.equal(res.headers.get("x-nextjs-cache"), "HIT")
  assert.ok((await res.text()).includes("<title>سفره‌ی یلدای " + title + "</title>"))
}
try {
  for (let i = 0; i < 50; i++) {
    const ready = await fetch(base + "/frontend-version").catch(() => null)
    if (ready?.ok) break
    await delay(100)
  }
  await visit(path, "یلدا &amp; Friends")
  await visit(path + "?ref=example", "یلدا &amp; Friends", true)
  await visit("/@example", "یلدا &amp; Friends", true)
  name = "Renamed"
  await visit(path, name)
  await visit(path, name, true)
  name = null
  assert.equal((await fetch(base + path)).status, 404)
  assert.equal((await fetch(base + path + "/render/nZm9v")).status, 404)
} finally {
  server.kill()
  backend.close()
}
