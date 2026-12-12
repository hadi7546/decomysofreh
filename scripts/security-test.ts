// Security regression tests for the H-1/M-1/M-2/M-4/M-5/L-2/L-3 fixes.
// Run with: node scripts/run-security-test.mjs
// Uses jiti (already in node_modules) with the @/ alias. DATA_DIR is pointed
// at a temp dir so the real database file is never touched.
import assert from "node:assert/strict"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "yalda-sec-test-"))

const { rateLimited, loginLocked, noteLoginFail } = await import("@/lib/guard")
const { readJsonCapped, readFormCapped } = await import("@/lib/body")
const { isExecutableBytes, looksLikeAudio, validateAudioBlob } = await import("@/lib/filecheck")
const db = await import("@/lib/db")

const req = (ip?: string, xff?: string) => {
  const headers: Record<string, string> = {}
  if (ip) headers["x-real-ip"] = ip
  if (xff) headers["x-forwarded-for"] = xff
  return new Request("http://test/", { headers })
}

let passed = 0
async function main() {
const t = async (name: string, fn: () => void | Promise<void>) => {
  await fn()
  passed++
  console.log("ok", name)
}

// ── H-1: capped reads ──────────────────────────────────────────
await t("H-1 json over cap returns tooLarge", async () => {
  const big = new Request("http://test/", { method: "POST", body: JSON.stringify({ x: "a".repeat(20_000) }), headers: { "content-type": "application/json" }, duplex: "half" } as RequestInit)
  const r = await readJsonCapped(big, 8000)
  assert.equal(r.ok, false)
  if (!r.ok) assert.equal(r.tooLarge, true)
})
await t("H-1 small json parses", async () => {
  const r = await readJsonCapped(new Request("http://test/", { method: "POST", body: '{"a":1}', headers: { "content-type": "application/json" }, duplex: "half" } as RequestInit), 8000)
  assert.deepEqual(r, { ok: true, value: { a: 1 } })
})
await t("H-1 multipart over cap returns tooLarge, small one parses", async () => {
  const big = new FormData()
  big.set("f", new Blob(["x".repeat(5000)]))
  const r1 = await readFormCapped(new Request("http://test/", { method: "POST", body: big, duplex: "half" } as RequestInit), 1000)
  assert.equal(r1.ok, false)
  const small = new FormData()
  small.set("name", "هادی")
  const r2 = await readFormCapped(new Request("http://test/", { method: "POST", body: small, duplex: "half" } as RequestInit), 8000)
  assert.equal(r2.ok, true)
  if (r2.ok) assert.equal(r2.value.get("name"), "هادی")
})

// ── M-1: per-pair lockout ──────────────────────────────────────
await t("M-1 five fails lock only that IP+account", () => {
  for (let i = 0; i < 5; i++) noteLoginFail(req("10.0.0.1"), "sofA")
  assert.equal(loginLocked(req("10.0.0.1"), "sofA"), true)
  assert.equal(loginLocked(req("10.0.0.2"), "sofA"), false)
  assert.equal(loginLocked(req("10.0.0.1"), "sofB"), false)
  assert.equal(loginLocked(req("10.0.0.1"), "admin"), false)
})
await t("M-1 global backstop trips at 50 fails across IPs", () => {
  for (let i = 0; i < 50; i++) noteLoginFail(req("10.1.0." + i), "sofC")
  assert.equal(loginLocked(req("10.9.9.9"), "sofC"), true)
  assert.equal(loginLocked(req("10.9.9.9"), "sofD"), false)
})

// ── M-2: only x-real-ip is trusted ─────────────────────────────
await t("M-2 spoofed x-forwarded-for does not change the bucket", () => {
  for (let i = 0; i < 3; i++) assert.equal(rateLimited(req("10.0.0.5", "9.9.9." + i), "m2", 3), false)
  assert.equal(rateLimited(req("10.0.0.5", "9.9.9.99"), "m2", 3), true)
  assert.equal(rateLimited(req("10.0.0.6", "9.9.9.99"), "m2", 3), false)
  assert.equal(rateLimited(req(undefined, "9.9.9.99"), "m2", 3), false)
})

// ── M-4: per-bucket eviction, no global flush ──────────────────
await t("M-4 flood of distinct keys keeps recent buckets limited", () => {
  for (let i = 0; i < 49_000; i++) rateLimited(req("192.168.1." + (i % 250) + "." + i, undefined), "flood", 1_000_000)
  for (let i = 0; i < 20; i++) assert.equal(rateLimited(req("10.0.0.7"), "m4", 20), false)
  for (let i = 0; i < 5000; i++) rateLimited(req("172.16.0." + i), "flood2", 1_000_000)
  assert.equal(rateLimited(req("10.0.0.7"), "m4", 20), true)
})

// ── M-5: LIKE escaping ─────────────────────────────────────────
await t("M-5 literal % and _ are matched literally, not as wildcards", async () => {
  const keys = { kdfSalt: "s", authKey: "a", pubKey: null, wrappedKey: "w" }
  const ids: Record<string, string> = {}
  for (const name of ["100%_x", "100%y", "100_x", "abc", "a\\b"]) ids[name] = (await db.createSofreh(name, "red", null, keys as never))!
  const names = (q: string) => db.searchSofrehs(q, "all", 30, 0).rows.map((r) => r.name).sort()
  assert.deepEqual(names("100%"), ["100%_x", "100%y"])
  assert.deepEqual(names("100%_"), ["100%_x"])
  assert.deepEqual(names("%"), ["100%_x", "100%y"])
  assert.deepEqual(names("_"), ["100%_x", "100_x"])
  assert.deepEqual(names("a\\b"), ["a\\b"])
  assert.deepEqual(names("abc"), ["abc"])
})

// ── L-2: magic bytes ───────────────────────────────────────────
await t("L-2 executables and scripts rejected by content", () => {
  assert.equal(isExecutableBytes(new Uint8Array([0x4d, 0x5a, 0x90, 0x00])), true)
  assert.equal(isExecutableBytes(new Uint8Array([0x7f, 0x45, 0x4c, 0x46])), true)
  assert.equal(isExecutableBytes(new Uint8Array([0xfe, 0xed, 0xfa, 0xcf])), true)
  assert.equal(isExecutableBytes(new Uint8Array([0xca, 0xfe, 0xba, 0xbe])), true)
  assert.equal(isExecutableBytes(new Uint8Array([0x23, 0x21, 0x2f, 0x62])), true)
  assert.equal(isExecutableBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46])), false)
  assert.equal(isExecutableBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), false)
  assert.equal(isExecutableBytes(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])), false)
})
await t("L-2 audio containers recognised, others rejected", async () => {
  assert.equal(looksLikeAudio("audio/webm", new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])), true)
  assert.equal(looksLikeAudio("audio/mp4", new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70])), true)
  assert.equal(looksLikeAudio("audio/ogg", new Uint8Array([0x4f, 0x67, 0x67, 0x53])), true)
  assert.equal(looksLikeAudio("audio/wav", new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45])), true)
  assert.equal(looksLikeAudio("audio/webm", new Uint8Array([0x4d, 0x5a, 0x90, 0x00])), false)
  assert.equal(looksLikeAudio("text/plain", new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])), false)
  assert.equal(await validateAudioBlob(new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2])], { type: "audio/webm" })), true)
  assert.equal(await validateAudioBlob(new Blob([new Uint8Array([0x4d, 0x5a])], { type: "audio/webm" })), false)
})

// ── L-3: sessions ─────────────────────────────────────────────
await t("L-3 owner login rotates prior sessions", async () => {
  const id = (await db.createSofreh("rot", "red", null, { kdfSalt: "s", authKey: "a", pubKey: null, wrappedKey: "w" } as never))!
  const first = db.newSession(id)
  assert.equal(db.hasSession(id, first), true)
  const second = db.newSession(id)
  assert.equal(db.hasSession(id, first), false)
  assert.equal(db.hasSession(id, second), true)
})
await t("L-3 admin login rotates prior sessions and lasts 7 days", () => {
  const first = db.newAdminSession()
  assert.equal(db.hasAdminSession(first), true)
  const second = db.newAdminSession()
  assert.equal(db.hasAdminSession(first), false)
  assert.equal(db.hasAdminSession(second), true)
  const conn = new DatabaseSync(join(process.env.DATA_DIR!, "sofreh.db"))
  const row = conn.prepare("SELECT expires_at FROM admin_session").get() as { expires_at: number }
  const days = (row.expires_at - Date.now()) / 86_400_000
  assert.ok(days > 6.9 && days <= 7, "admin session is " + days + " days")
})

console.log("security-test: " + passed + " passed")
}
await main()
