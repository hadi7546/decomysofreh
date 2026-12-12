// HTTP tests for in-app support replies, against a real production build on
// a temp DATA_DIR. Run after `npm run build` with:
//   node scripts/contact-reply-test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createHash, randomBytes, scryptSync } from "node:crypto"
import { mkdtempSync, openSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

const serverLog = openSync("/tmp/contact-reply-server.log", "w")
const PORT = 3751
const BASE = "http://127.0.0.1:" + PORT
const DATA_DIR = mkdtempSync(join(tmpdir(), "yalda-contact-reply-"))
const ADMIN_PASSWORD = "admin-contact-test-pw"
const ADMIN_PATH = "test-admin-path-5678"
const salt = randomBytes(16)
const ADMIN_PASSWORD_HASH = "scrypt$" + salt.toString("hex") + "$" + scryptSync(ADMIN_PASSWORD, salt, 32).toString("hex")

const server = spawn("./node_modules/.bin/next", ["start", "-p", String(PORT)], {
  env: { ...process.env, DATA_DIR, ADMIN_PATH, ADMIN_PASSWORD_HASH, SITE_URL: BASE, UNLOCK_AT: "2020-01-01T00:00:00+03:30" },
  stdio: ["ignore", serverLog, serverLog],
})
const kill = () => server.kill("SIGTERM")
process.on("exit", kill)

async function waitUp() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + "/")
      if (r.status === 200) break
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  await fetch(BASE + "/api/sofreh/nope123/owner/login").catch(() => {})
  for (let i = 0; i < 60; i++) {
    try {
      const probe = new DatabaseSync(join(DATA_DIR, "sofreh.db"))
      probe.prepare("SELECT sender_hash, reply, reply_at FROM contact LIMIT 1").get()
      probe.close()
      return
    } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error("server did not come up")
}

let passed = 0
const t = async (name, fn) => {
  await fn()
  passed++
  console.log("ok", name)
}

await waitUp()
const db = new DatabaseSync(join(DATA_DIR, "sofreh.db"))
const LEGACY_ID = "legacycontact001"
db.prepare("INSERT INTO contact (id, contact, message, read, created_at) VALUES (?, ?, ?, 0, ?)").run(
  LEGACY_ID,
  "قدیمی",
  "LEGACY-CONTACT-MARKER",
  Date.now() - 60_000,
)

const postContact = (ip, body, cookie) =>
  fetch(BASE + "/api/contact", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": ip, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  })

let senderCookie = ""
let senderToken = ""
let firstId = ""
let secondId = ""

await t("first contact message sets a dedicated cookie and stores only its hash", async () => {
  const r = await postContact("10.8.0.1", { contact: "@First_User", message: "FIRST-CONTACT-MARKER" }, "__Host-sofreh_contact=invalid")
  assert.equal(r.status, 200)
  const setCookie = r.headers.get("set-cookie") ?? ""
  assert.ok(setCookie.startsWith("__Host-sofreh_contact="), setCookie)
  assert.ok(setCookie.includes("Path=/"), setCookie)
  assert.ok(setCookie.includes("HttpOnly"), setCookie)
  assert.ok(setCookie.includes("Secure"), setCookie)
  assert.ok(setCookie.includes("SameSite=Lax"), setCookie)
  assert.ok(setCookie.includes("Max-Age=15552000"), setCookie)
  senderCookie = setCookie.split(";")[0]
  senderToken = decodeURIComponent(senderCookie.split("=")[1])
  const row = db.prepare("SELECT id, telegram, sender_hash, reply, reply_at, read FROM contact WHERE message = ?").get("FIRST-CONTACT-MARKER")
  assert.equal(row.telegram, "First_User")
  firstId = row.id
  assert.equal(row.sender_hash, createHash("sha256").update(senderToken).digest("hex"))
  assert.notEqual(row.sender_hash, senderToken)
  assert.equal(row.reply, null)
  assert.equal(row.reply_at, null)
  assert.equal(row.read, 0)
})

await new Promise((r) => setTimeout(r, 10))
await t("second message from the same browser reuses the cookie identity", async () => {
  const r = await postContact("10.8.0.2", { contact: "https://t.me/second_user", message: "SECOND-CONTACT-MARKER" }, senderCookie)
  assert.equal(r.status, 200)
  assert.ok(!(r.headers.get("set-cookie") ?? "").includes("__Host-sofreh_contact="))
  const rows = db.prepare("SELECT id, sender_hash FROM contact WHERE message LIKE '%-CONTACT-MARKER' AND id <> ? ORDER BY created_at").all(LEGACY_ID)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].sender_hash, rows[1].sender_hash)
  secondId = rows[1].id
})

const postReply = (body, cookie) =>
  fetch(BASE + "/api/admin/contact-reply", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": "10.8.1.1", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  })

await t("admin reply endpoint is 404 without a session", async () => {
  const r = await postReply({ id: firstId, reply: "REPLY-MARKER-ONE" })
  assert.equal(r.status, 404)
  assert.equal(db.prepare("SELECT reply FROM contact WHERE id = ?").get(firstId).reply, null)
})

const adminLogin = await fetch(BASE + "/api/admin/login", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ slug: ADMIN_PATH, password: ADMIN_PASSWORD }),
})
assert.equal(adminLogin.status, 200)
const adminCookie = (adminLogin.headers.get("set-cookie") ?? "").split(";")[0]

await t("admin reply is stored and marks the message read", async () => {
  const r = await postReply({ id: firstId, reply: "REPLY-MARKER-ONE" }, adminCookie)
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { ok: true, reply: "REPLY-MARKER-ONE" })
  const row = db.prepare("SELECT reply, reply_at, read FROM contact WHERE id = ?").get(firstId)
  assert.equal(row.reply, "REPLY-MARKER-ONE")
  assert.equal(typeof row.reply_at, "number")
  assert.equal(row.read, 1)
})

await t("sender sees both messages newest first, each with its reply state", async () => {
  const r = await fetch(BASE + "/about", { headers: { cookie: senderCookie } })
  assert.equal(r.status, 200)
  const html = await r.text()
  assert.ok(html.includes("پیام‌های تو"))
  assert.ok(html.includes("FIRST-CONTACT-MARKER"))
  assert.ok(html.includes("SECOND-CONTACT-MARKER"))
  assert.ok(html.includes("REPLY-MARKER-ONE"))
  assert.ok(html.includes("هنوز جوابی نیومده"))
  assert.ok(html.indexOf("SECOND-CONTACT-MARKER") < html.indexOf("FIRST-CONTACT-MARKER"))
})

await t("reply and messages are absent for no cookie and a different cookie", async () => {
  const otherToken = randomBytes(24).toString("base64url")
  for (const headers of [{}, { cookie: "__Host-sofreh_contact=" + otherToken }]) {
    const r = await fetch(BASE + "/about", { headers })
    assert.equal(r.status, 200)
    const html = await r.text()
    assert.ok(!html.includes("پیام‌های تو"))
    assert.ok(!html.includes("FIRST-CONTACT-MARKER"))
    assert.ok(!html.includes("SECOND-CONTACT-MARKER"))
    assert.ok(!html.includes("REPLY-MARKER-ONE"))
  }
})

await t("oversize reply is rejected and the stored reply is unchanged", async () => {
  const r = await postReply({ id: firstId, reply: "x".repeat(2001) }, adminCookie)
  assert.equal(r.status, 400)
  assert.equal(db.prepare("SELECT reply FROM contact WHERE id = ?").get(firstId).reply, "REPLY-MARKER-ONE")
})

await t("admin can edit the reply and the sender sees the new text only", async () => {
  const r = await postReply({ id: firstId, reply: "REPLY-MARKER-EDITED" }, adminCookie)
  assert.equal(r.status, 200)
  const html = await (await fetch(BASE + "/about", { headers: { cookie: senderCookie } })).text()
  assert.ok(html.includes("REPLY-MARKER-EDITED"))
  assert.ok(!html.includes("REPLY-MARKER-ONE"))
})

await t("admin contacts page shows the reply box and the legacy no-reply note", async () => {
  const r = await fetch(BASE + "/" + ADMIN_PATH + "/contacts", { headers: { cookie: adminCookie } })
  assert.equal(r.status, 200)
  const html = await r.text()
  assert.ok(html.includes("REPLY-MARKER-EDITED"))
  assert.ok(html.includes("ویرایش جواب"))
  assert.ok(html.includes("این پیام قبل از راه‌اندازی جواب داخل اپ اومده"))
  assert.ok(html.includes("https://t.me/First_User"), "admin sees the telegram link")
  assert.ok(html.includes("@First_User"))
  const senderHash = db.prepare("SELECT sender_hash FROM contact WHERE id = ?").get(firstId).sender_hash
  assert.ok(!html.includes(senderHash), "sender hash must not be exposed to the admin client")
})

await t("legacy contact rows cannot be answered in-app", async () => {
  const r = await postReply({ id: LEGACY_ID, reply: "should not store" }, adminCookie)
  assert.equal(r.status, 404)
  assert.equal(db.prepare("SELECT reply FROM contact WHERE id = ?").get(LEGACY_ID).reply, null)
})

await t("clearing the reply removes it from the DB and sender page", async () => {
  const r = await postReply({ id: firstId, reply: "" }, adminCookie)
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { ok: true, reply: null })
  const row = db.prepare("SELECT reply, reply_at, read FROM contact WHERE id = ?").get(firstId)
  assert.equal(row.reply, null)
  assert.equal(row.reply_at, null)
  assert.equal(row.read, 1)
  const html = await (await fetch(BASE + "/about", { headers: { cookie: senderCookie } })).text()
  assert.ok(!html.includes("REPLY-MARKER-EDITED"))
  assert.ok(html.includes("هنوز جوابی نیومده"))
  assert.ok(secondId)
})

await t("contact way is optional: empty is accepted and stored empty", async () => {
  const bodies = [{ message: "NO-CONTACT-MARKER" }, { contact: "   ", message: "NO-CONTACT-MARKER" }, { contact: 42, message: "NO-CONTACT-MARKER" }]
  for (const [i, body] of bodies.entries()) {
    const r = await postContact("10.8.4." + (1 + i), body)
    assert.equal(r.status, 200)
  }
  const rows = db.prepare("SELECT contact, telegram FROM contact WHERE message = ?").all("NO-CONTACT-MARKER")
  assert.equal(rows.length, 3)
  assert.ok(rows.every((r) => r.telegram === null && r.contact === ""))
})

await t("non-telegram contact text is accepted and shown in admin without a t.me link", async () => {
  const others = ["09123456789", "someone@example.com", "نام فارسی", "bad-dash"]
  for (const [i, contact] of others.entries()) {
    const r = await postContact("10.8.4." + (10 + i), { contact, message: "OTHER-CONTACT-MARKER-" + i })
    assert.equal(r.status, 200, contact)
    const row = db.prepare("SELECT contact, telegram FROM contact WHERE message = ?").get("OTHER-CONTACT-MARKER-" + i)
    assert.equal(row.contact, contact)
    assert.equal(row.telegram, null)
  }
  const html = await (await fetch(BASE + "/" + ADMIN_PATH + "/contacts", { headers: { cookie: adminCookie } })).text()
  for (const contact of others) assert.ok(html.includes(contact), "admin sees " + contact)
  assert.ok(!html.includes("https://t.me/09123456789"), "phone number gets no telegram link")
  assert.ok(html.includes("https://t.me/First_User"), "telegram contact still linked")
})

await t("telegram pasted as t.me link is stored clean", async () => {
  const row = db.prepare("SELECT telegram FROM contact WHERE message = ?").get("SECOND-CONTACT-MARKER")
  assert.equal(row.telegram, "second_user")
  const legacy = db.prepare("SELECT telegram FROM contact WHERE id = ?").get(LEGACY_ID)
  assert.equal(legacy.telegram, null)
})

await t("honeypot silently drops without a row or cookie", async () => {
  const before = db.prepare("SELECT COUNT(*) AS c FROM contact").get().c
  const r = await postContact("10.8.2.1", { contact: "bot_user", message: "HONEYPOT-MARKER", website: "https://example.com" })
  assert.equal(r.status, 200)
  assert.ok(!(r.headers.get("set-cookie") ?? "").includes("__Host-sofreh_contact="))
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM contact").get().c, before)
})

await t("contact rate limit still applies", async () => {
  for (let i = 0; i < 5; i++) {
    const r = await postContact("10.8.3.1", { contact: "rate_user", message: "RATE-MARKER-" + i })
    assert.equal(r.status, 200)
  }
  const sixth = await postContact("10.8.3.1", { contact: "rate_user", message: "RATE-MARKER-6" })
  assert.equal(sixth.status, 429)
})

console.log("contact-reply-test: " + passed + " passed")
db.close()
kill()
process.exit(0)
