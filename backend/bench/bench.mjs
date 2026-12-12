// Load harness for Go vs Node comparison on the same seeded DB.
// Usage: node bench.mjs <baseUrl> <sampleSofrehId> [secondsPerTest=10] [concurrency=20]
// Copy the seeded DATA_DIR per server; placement POST mutates (unique guest
// cookie + x-real-ip per request to stay under rate limits; sealed enc is
// shape-valid dummy, matching what the server validates).
const base = process.argv[2], sample = process.argv[3]
const secs = Number(process.argv[4] ?? 10), conc = Number(process.argv[5] ?? 20)
if (!base || !sample) { console.error("usage: node bench.mjs <baseUrl> <sampleId>"); process.exit(1) }
const enc = { epk: "A".repeat(87), iv: "A".repeat(16), ct: "A".repeat(64) }
let seq = 0
const uniqIp = () => `10.${(seq >> 16) & 255}.${(seq >> 8) & 255}.${seq++ & 255}`
const uniqGuest = () => Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url")

async function run(name, makeReq) {
  const lat = []; let ok = 0, err = 0
  const end = Date.now() + secs * 1000
  async function worker() {
    while (Date.now() < end) {
      const t = performance.now()
      try {
        const res = await makeReq()
        await res.arrayBuffer()
        lat.push(performance.now() - t)
        if (res.status < 400 || res.status === 304) ok++; else err++
      } catch { err++ }
    }
  }
  const t0 = Date.now()
  await Promise.all(Array.from({ length: conc }, worker))
  const dur = (Date.now() - t0) / 1000
  lat.sort((a, b) => a - b)
  const p = (q) => lat.length ? lat[Math.min(lat.length - 1, Math.floor(q * lat.length))].toFixed(1) : "-"
  console.log(`${name.padEnd(28)} rps=${(ok / dur).toFixed(0).padStart(6)}  p50=${p(0.5)}ms  p95=${p(0.95)}ms  ok=${ok} err=${err}`)
}

await run("board GET (cached/etag)", () =>
  fetch(`${base}/api/sofreh/${sample}/items`, { headers: { "x-real-ip": uniqIp() } }))
await run("placement POST", () =>
  fetch(`${base}/api/sofreh/${sample}/items`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": uniqIp(), cookie: `sofreh_guest=${uniqGuest()}` },
    body: JSON.stringify({ kind: "candle", x: Math.random(), y: Math.random(), guest: "بنچ", enc }),
  }))
await run("design 540", () => fetch(`${base}/api/design/toranj?w=540`))
await run("home GET (Node SSR)", () => fetch(`${base}/`, { headers: { "x-real-ip": uniqIp() } }))
console.log("note: admin endpoints need a session cookie; add manually when comparing admin summary/search")
