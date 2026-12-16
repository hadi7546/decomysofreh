// Local test for yalda-go (test-only backend). Mirrors ~/workspace/your_files/yalda-e2e-test.mjs
// plus full API coverage: files, admin, fal, contact, image, legacy migration, cross-compat with Node.
// Run: node test-local.mjs   (starts/stops servers itself; temp DATA_DIRs under /tmp)
import { spawn } from "node:child_process"
import { createHash, randomBytes, scryptSync } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { readFileSync, writeFileSync } from "node:fs"

const GO_BIN = "/tmp/yalda-go-test"
const GO_DATA = "/tmp/yalda-go-data"
const NODE_DATA = "/tmp/yalda-node-xcompat"
const GO_PORT = 3751
const GO_LOCKED_PORT = 3752
const NODE_PORT = 3749
const PAST_UNLOCK = "2026-12-01T18:00:00+03:30"
const ADMIN_PATH = "test-admin-path-1234"
const ADMIN_PW = "admin-pass-123"
const adminSalt = randomBytes(16)
const ADMIN_HASH = "scrypt$" + adminSalt.toString("hex") + "$" + scryptSync(ADMIN_PW, adminSalt, 32).toString("hex")

let pass = 0, fail = 0
const failures = []
function check(name, ok, extra = "") {
  if (ok) { pass++; console.log("  PASS", name) }
  else { fail++; failures.push(name); console.log("  FAIL", name, extra) }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

// ---- cookie jars ----
function jar() { return { cookies: {} } }
function storeCookies(j, res) {
  const sc = res.headers.getSetCookie?.() ?? []
  for (const c of sc) {
    const [nv] = c.split(";")
    const i = nv.indexOf("=")
    if (i > 0) j.cookies[nv.slice(0, i).trim()] = decodeURIComponent(nv.slice(i + 1))
  }
}
let ipCounter = 0
async function req(base, j, path, opts = {}) {
  const headers = { ...(opts.headers ?? {}) }
  // distinct client IP per request (like real users behind nginx); the
  // rate-limit check below uses one fixed IP on purpose.
  if (!headers["x-real-ip"]) {
    ipCounter++
    headers["x-real-ip"] = `10.0.${(ipCounter >> 8) & 255}.${ipCounter & 255}`
  }
  const ck = Object.entries(j?.cookies ?? {}).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("; ")
  if (ck) headers.cookie = ck
  const res = await fetch(base + path, { ...opts, headers })
  if (j) storeCookies(j, res)
  return res
}
async function jreq(base, j, path, opts = {}) {
  const res = await req(base, j, path, opts)
  const text = await res.text()
  let body = null
  try { body = JSON.parse(text) } catch {}
  return { status: res.status, body, text, headers: res.headers, res }
}

// ---- E2E helpers (mirror src/lib/e2e.ts) ----
const te = new TextEncoder(), td = new TextDecoder()
const b64u = (b) => Buffer.from(b).toString("base64url")
const unb64u = (s) => Buffer.from(s, "base64url")
async function deriveKeys(password, salt) {
  const pw = await crypto.subtle.importKey("raw", te.encode(password.normalize("NFC")), "PBKDF2", false, ["deriveBits"])
  const master = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64u(salt), iterations: 600_000 }, pw, 256)
  const hk = await crypto.subtle.importKey("raw", master, "HKDF", false, ["deriveBits", "deriveKey"])
  const hkdf = (info) => ({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: te.encode(info) })
  const authKey = b64u(await crypto.subtle.deriveBits(hkdf("sofreh auth v1"), hk, 256))
  const wrapKey = await crypto.subtle.deriveKey(hkdf("sofreh wrap v1"), hk, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
  return { authKey, wrapKey }
}
async function newKeypair(wrapKey) {
  const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])
  const pub = await crypto.subtle.exportKey("jwk", kp.publicKey)
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", kp.privateKey)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wrapKey, pkcs8)
  return {
    pubKey: JSON.stringify({ kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y }),
    wrappedKey: JSON.stringify({ iv: b64u(iv), ct: b64u(ct) }),
    priv: kp.privateKey,
  }
}
async function seal(pubKey, text) {
  const recipient = await crypto.subtle.importKey("jwk", { ...JSON.parse(pubKey), ext: true }, { name: "ECDH", namedCurve: "P-256" }, true, [])
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])
  const epkRaw = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey))
  const secret = await crypto.subtle.deriveBits({ name: "ECDH", public: recipient }, eph.privateKey, 256)
  const hk = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"])
  const key = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: epkRaw, info: te.encode("sofreh message v1") }, hk, { name: "AES-GCM", length: 256 }, false, ["encrypt"])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, te.encode(text))
  return { epk: b64u(epkRaw), iv: b64u(iv), ct: b64u(ct) }
}
async function openMsg(priv, s) {
  const epkRaw = unb64u(s.epk)
  const epk = await crypto.subtle.importKey("raw", epkRaw, { name: "ECDH", namedCurve: "P-256" }, false, [])
  const secret = await crypto.subtle.deriveBits({ name: "ECDH", public: epk }, priv, 256)
  const hk = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"])
  const key = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: epkRaw, info: te.encode("sofreh message v1") }, hk, { name: "AES-GCM", length: 256 }, false, ["decrypt"])
  return td.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(s.iv) }, key, unb64u(s.ct)))
}
const newSalt = () => b64u(crypto.getRandomValues(new Uint8Array(16)))

// ---- server management ----
let procs = []
function startGo(port, dataDir, unlockAt) {
  const p = spawn(GO_BIN, [], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, UNLOCK_AT: unlockAt, ADMIN_PATH, ADMIN_PASSWORD_HASH: ADMIN_HASH },
    stdio: "ignore",
  })
  procs.push(p)
  return p
}
function startNode(port, dataDir, unlockAt) {
  const p = spawn("node", ["node_modules/.bin/next", "start", "-p", String(port)], {
    cwd: "/home/hatch/workspace/yalda-sofreh",
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, UNLOCK_AT: unlockAt, ADMIN_PATH, ADMIN_PASSWORD_HASH: ADMIN_HASH },
    stdio: "ignore",
  })
  procs.push(p)
  return p
}
async function waitUp(base, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(base + "/api/sofreh/does-not-exist-zzz")
      if (r.status === 404) return true
    } catch {}
    await sleep(500)
  }
  return false
}
function stop(p) { try { p.kill("SIGTERM") } catch {} }

async function main() {
  console.log("== yalda-go local test ==")
  // clean dirs
  const { execSync } = await import("node:child_process")
  execSync(`rm -rf ${GO_DATA} ${NODE_DATA}`)

  // ---------- GO server, unlocked ----------
  console.log("-- Go server (unlocked) --")
  startGo(GO_PORT, GO_DATA, PAST_UNLOCK)
  const GO = `http://127.0.0.1:${GO_PORT}`
  check("go server up", await waitUp(GO))

  // A. create E2E sofreh
  const pw = "ramz-test-123"
  const salt = newSalt()
  const { authKey, wrapKey } = await deriveKeys(pw, salt)
  const kp = await newKeypair(wrapKey)
  const form = new FormData()
  form.append("name", "هادی")
  form.append("design", "qashqai")
  form.append("kdfSalt", salt)
  form.append("authKey", authKey)
  form.append("pubKey", kp.pubKey)
  form.append("wrappedKey", kp.wrappedKey)
  let r = await jreq(GO, jar(), "/api/sofreh", { method: "POST", body: form })
  check("A create E2E sofreh 200", r.status === 200 && /^[0-9a-f]{24}$/.test(r.body?.id ?? ""), JSON.stringify(r.body))
  const sid = r.body.id

  // B. scrypt parity: Node scrypt(authKey, owner_salt) == owner_hash in DB
  const db = new DatabaseSync(GO_DATA + "/sofreh.db")
  const row = db.prepare("SELECT owner_salt, owner_hash FROM sofreh WHERE id = ?").get(sid)
  const nodeHash = scryptSync(authKey, Buffer.from(row.owner_salt, "hex"), 32).toString("hex")
  check("B scrypt parity (Go hash == Node scrypt)", nodeHash === row.owner_hash)

  // C. GET sofreh
  r = await jreq(GO, jar(), `/api/sofreh/${sid}`)
  check("C GET sofreh 200 + name", r.status === 200 && r.body?.sofreh?.name === "هادی" && r.body?.total === 0, r.text.slice(0, 200))

  // D. place sealed item + decrypt via owner view
  const gj = jar()
  const enc = await seal(kp.pubKey, "سلام یلدا")
  r = await jreq(GO, gj, `/api/sofreh/${sid}/items`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "pomegranate", x: 0.5, y: 0.5, guest: "تارا", enc }),
  })
  check("D place sealed item 200", r.status === 200 && !!r.body?.id, JSON.stringify(r.body))
  const itemId = r.body?.id

  // E. duplicate guest -> 409 (same jar = same guest cookie)
  const enc2 = await seal(kp.pubKey, "دوباره")
  r = await jreq(GO, gj, `/api/sofreh/${sid}/items`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "candle", x: 0.2, y: 0.2, guest: "تارا", enc: enc2 }),
  })
  check("E duplicate guest 409", r.status === 409, r.text.slice(0, 120))

  // F. invalid inputs
  const badCases = [
    ["bad kind", { kind: "nope", x: 0.5, y: 0.5, guest: "الف", enc }],
    ["x out of range", { kind: "candle", x: 1.5, y: 0.5, guest: "الف", enc }],
    ["malformed enc", { kind: "candle", x: 0.5, y: 0.5, guest: "الف", enc: { epk: "x", iv: "y", ct: "z" } }],
    ["empty guest", { kind: "candle", x: 0.5, y: 0.5, guest: "   ", enc }],
  ]
  for (const [name, body] of badCases) {
    r = await jreq(GO, jar(), `/api/sofreh/${sid}/items`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    })
    check("F " + name + " -> 400", r.status === 400, r.text.slice(0, 100))
  }

  // G+H. owner login + owner view
  const oj = jar()
  r = await jreq(GO, oj, `/api/sofreh/${sid}/owner/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ authKey: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }),
  })
  check("G owner login wrong authKey 401", r.status === 401, r.text.slice(0, 100))
  r = await jreq(GO, oj, `/api/sofreh/${sid}/owner/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ authKey }),
  })
  check("G owner login correct 200 + wrappedKey", r.status === 200 && r.body?.wrappedKey === kp.wrappedKey, JSON.stringify(r.body)?.slice(0, 120))
  r = await jreq(GO, jar(), `/api/sofreh/${sid}/owner`)
  check("H owner view without session 401", r.status === 401)
  r = await jreq(GO, oj, `/api/sofreh/${sid}/owner`)
  const opened = r.status === 200 ? await openMsg(kp.priv, r.body.pages[0].items[0].enc) : null
  check("H owner view decrypts 'سلام یلدا'", r.status === 200 && r.body?.unlocked === true && opened === "سلام یلدا", String(opened))
  check("H owner view has no plaintext message field", r.status === 200 && r.body.pages[0].items[0].message === undefined)

  // I. page spill: 35 more items (36 total), 36th on page 2
  let lastSofrehId = null
  for (let i = 0; i < 35; i++) {
    const e = await seal(kp.pubKey, "پیام " + i)
    const rr = await jreq(GO, jar(), `/api/sofreh/${sid}/items`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "candle", x: 0.1 + (i % 8) * 0.1, y: 0.3, guest: "مهمان" + i, enc: e }),
    })
    if (rr.status !== 200) { check("I spill placement " + i + " 200", false, rr.text.slice(0, 150)); break }
    lastSofrehId = rr.body.sofrehId
    if (i === 34) check("I 36th item lands on a new page", rr.body.sofrehId !== sid, rr.body.sofrehId)
  }
  r = await jreq(GO, oj, `/api/sofreh/${sid}/owner`)
  const pages = r.body?.pages ?? []
  const totalItems = pages.reduce((n, p) => n + p.items.length, 0)
  check("I owner view 2 pages / 36 items", pages.length === 2 && totalItems === 36, `${pages.length} pages, ${totalItems} items`)
  const spillItem = pages[1]?.items?.[0]
  const spillOpened = spillItem ? await openMsg(kp.priv, spillItem.enc) : null
  check("I spilled page item decrypts with same key", spillOpened === "پیام 34", String(spillOpened))

  // J. legacy sofreh: insert directly, plaintext item, login migrates
  const legacyPw = "legacy-pass-9"
  const legacySalt = randomBytes(16).toString("hex")
  const legacyHash = scryptSync(legacyPw, Buffer.from(legacySalt, "hex"), 32).toString("hex")
  const legacyId = "aabbccddeeff001122334455"
  db.prepare("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(legacyId, legacySalt, legacyHash, "قدیمی", "kashan", null, Date.now())
  r = await jreq(GO, jar(), `/api/sofreh/${legacyId}/items`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "tea", x: 0.4, y: 0.4, guest: "مهمان قدیمی", message: "نامه قدیمی" }),
  })
  check("J legacy plaintext placement 200", r.status === 200, r.text.slice(0, 120))
  const lj = jar()
  const lsalt = newSalt()
  const lkeys = await deriveKeys(legacyPw, lsalt)
  const lkp = await newKeypair(lkeys.wrapKey)
  r = await jreq(GO, lj, `/api/sofreh/${legacyId}/owner/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: legacyPw, setup: { kdfSalt: lsalt, authKey: lkeys.authKey, pubKey: lkp.pubKey, wrappedKey: lkp.wrappedKey } }),
  })
  check("J legacy login with password+setup 200", r.status === 200, r.text.slice(0, 120))
  const lrow = db.prepare("SELECT owner_hash, owner_salt, pub_key, kdf_salt FROM sofreh WHERE id = ?").get(legacyId)
  const litem = db.prepare("SELECT enc, message FROM item WHERE sofreh_id = ?").get(legacyId)
  check("J migration: message sealed, plaintext wiped", litem.enc != null && litem.message === "", JSON.stringify(litem)?.slice(0, 100))
  check("J migration: hash == scrypt(new authKey)", scryptSync(lkeys.authKey, Buffer.from(lrow.owner_salt, "hex"), 32).toString("hex") === lrow.owner_hash)
  check("J migration: keys set", lrow.pub_key === lkp.pubKey && lrow.kdf_salt === lsalt)
  r = await jreq(GO, lj, `/api/sofreh/${legacyId}/owner`)
  const lOpened = r.status === 200 ? await openMsg(lkp.priv, r.body.pages[0].items[0].enc) : null
  check("J migrated legacy message decrypts 'نامه قدیمی'", lOpened === "نامه قدیمی", String(lOpened))

  // K. file attach on Hadi's group id
  const hadiSalt = newSalt()
  const hadiKeys = await deriveKeys("hadi-pass", hadiSalt)
  const hadiKp = await newKeypair(hadiKeys.wrapKey)
  const hadiSaltHex = randomBytes(16).toString("hex")
  const hadiHashHex = scryptSync(hadiKeys.authKey, Buffer.from(hadiSaltHex, "hex"), 32).toString("hex")
  db.prepare("INSERT INTO sofreh (id, owner_salt, owner_hash, name, design, image, created_at, kdf_salt, pub_key, wrapped_key, group_id, page) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run("1ZLq6SgjyZi1mFWH", hadiSaltHex, hadiHashHex, "هادی", "qashqai", null, Date.now(), hadiSalt, hadiKp.pubKey, hadiKp.wrappedKey, "1ZLq6SgjyZi1mFWH", 0)
  // 1x1 transparent PNG
  const pngBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64")
  const fform = new FormData()
  fform.append("kind", "ajil")
  fform.append("x", "0.3"); fform.append("y", "0.3")
  fform.append("guest", "ضمیمه‌کن")
  fform.append("enc", JSON.stringify(await seal(hadiKp.pubKey, "با عکس")))
  fform.append("file", new Blob([pngBytes], { type: "image/png" }), "عکس.png")
  r = await jreq(GO, jar(), `/api/sofreh/1ZLq6SgjyZi1mFWH/items`, { method: "POST", body: fform })
  check("K picture attach 200", r.status === 200 && r.body?.file?.name === "عکس.png", JSON.stringify(r.body))
  const fileItemId = r.body?.id
  r = await req(GO, jar(), `/api/item/${fileItemId}/file`)
  check("K picture download without session 401", r.status === 401)
  const hoj = jar()
  await jreq(GO, hoj, `/api/sofreh/1ZLq6SgjyZi1mFWH/owner/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ authKey: hadiKeys.authKey }),
  })
  r = await req(GO, hoj, `/api/item/${fileItemId}/file`)
  const dl = Buffer.from(await r.arrayBuffer())
  check("K picture download with session: exact bytes + image/png", r.status === 200 && dl.equals(pngBytes) && r.headers.get("content-type") === "image/png", r.status + " " + r.headers.get("content-type"))
  // pictures now work on every sofreh (the old group gate is gone)
  const fform2 = new FormData()
  fform2.append("kind", "ajil"); fform2.append("x", "0.3"); fform2.append("y", "0.3")
  fform2.append("guest", "عکس‌همه‌جا")
  fform2.append("enc", JSON.stringify(await seal(kp.pubKey, "x")))
  fform2.append("file", new Blob([pngBytes], { type: "image/png" }), "p.png")
  r = await jreq(GO, jar(), `/api/sofreh/${sid}/items`, { method: "POST", body: fform2 })
  check("K picture on any sofreh 200", r.status === 200, r.text.slice(0, 100))
  // non-picture file -> 400
  const fform5 = new FormData()
  fform5.append("kind", "ajil"); fform5.append("x", "0.3"); fform5.append("y", "0.3")
  fform5.append("guest", "فایل‌متنی")
  fform5.append("enc", JSON.stringify(await seal(hadiKp.pubKey, "x")))
  fform5.append("file", new Blob([Buffer.from("not a picture")], { type: "text/plain" }), "a.txt")
  r = await jreq(GO, jar(), `/api/sofreh/1ZLq6SgjyZi1mFWH/items`, { method: "POST", body: fform5 })
  check("K non-picture file 400", r.status === 400, r.text.slice(0, 100))
  // oversize picture -> 413
  const big = new Blob([Buffer.alloc(1024 * 1024 + 1)], { type: "image/png" })
  const fform3 = new FormData()
  fform3.append("kind", "ajil"); fform3.append("x", "0.3"); fform3.append("y", "0.3")
  fform3.append("guest", "بزرگ")
  fform3.append("enc", JSON.stringify(await seal(hadiKp.pubKey, "x")))
  fform3.append("file", big, "big.png")
  r = await jreq(GO, jar(), `/api/sofreh/1ZLq6SgjyZi1mFWH/items`, { method: "POST", body: fform3 })
  check("K oversize picture 413", r.status === 413, r.text.slice(0, 100))

  // L. admin
  const aj = jar()
  r = await jreq(GO, aj, "/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug: "wrong-slug-here-123", password: ADMIN_PW }) })
  check("L admin login wrong slug 404", r.status === 404)
  r = await jreq(GO, aj, "/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug: ADMIN_PATH, password: "wrong" }) })
  check("L admin login wrong password 401", r.status === 401)
  r = await jreq(GO, aj, "/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug: ADMIN_PATH, password: ADMIN_PW }) })
  check("L admin login correct 200", r.status === 200 && r.body?.ok === true, r.text.slice(0, 100))
  r = await jreq(GO, jar(), "/api/admin/data")
  check("L admin data without session 404", r.status === 404)
  r = await jreq(GO, aj, "/api/admin/data")
  check("L admin data 200 + stats", r.status === 200 && typeof r.body?.stats?.sofrehs === "number" && r.body?.stats?.items >= 36, JSON.stringify(r.body?.stats))
  r = await jreq(GO, aj, "/api/admin/file-upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }) })
  check("L admin toggle OFF", r.status === 200 && r.body?.enabled === false, JSON.stringify(r.body))
  const fform4 = new FormData()
  fform4.append("kind", "ajil"); fform4.append("x", "0.3"); fform4.append("y", "0.3")
  fform4.append("guest", "وقتی خاموشه")
  fform4.append("enc", JSON.stringify(await seal(hadiKp.pubKey, "x")))
  fform4.append("file", new Blob([pngBytes], { type: "image/png" }), "p.png")
  r = await jreq(GO, jar(), `/api/sofreh/1ZLq6SgjyZi1mFWH/items`, { method: "POST", body: fform4 })
  check("L file while toggle OFF 400", r.status === 400, r.text.slice(0, 100))
  r = await jreq(GO, aj, "/api/admin/file-upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: true }) })
  check("L admin toggle ON", r.status === 200 && r.body?.enabled === true)
  r = await jreq(GO, jar(), "/api/admin/file-upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }) })
  check("L toggle without session 404", r.status === 404)

  // M. fal
  const ganjoorIds = await (await fetch("https://api.ganjoor.net/api/ganjoor/cat/24?poems=true")).json()
  const validFal = ganjoorIds.cat.poems[0].id
  r = await jreq(GO, jar(), `/api/fal?id=${validFal}`)
  check("M fal valid id 200 + couplets", r.status === 200 && Array.isArray(r.body?.couplets) && r.body.couplets.length > 0, r.text.slice(0, 120))
  r = await jreq(GO, jar(), `/api/fal?id=999999999`)
  check("M fal invalid id 404", r.status === 404)
  r = await jreq(GO, jar(), `/api/fal`)
  check("M fal random 200", r.status === 200 && !!r.body?.title, r.text.slice(0, 120))
  // falId in item placement: valid + invalid
  const fe = await seal(kp.pubKey, "با فال")
  r = await jreq(GO, jar(), `/api/sofreh/${sid}/items`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "divan", x: 0.5, y: 0.5, guest: "فال‌گیر", enc: fe, falId: validFal }),
  })
  check("M divan item with valid falId 200", r.status === 200, r.text.slice(0, 120))
  const fe2 = await seal(kp.pubKey, "فال بد")
  r = await jreq(GO, jar(), `/api/sofreh/${sid}/items`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "divan", x: 0.5, y: 0.5, guest: "فال‌بد", enc: fe2, falId: 999999999 }),
  })
  check("M divan item with invalid falId 400", r.status === 400, r.text.slice(0, 120))
  const fe3 = await seal(kp.pubKey, "فال اشتباه")
  r = await jreq(GO, jar(), `/api/sofreh/${sid}/items`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "candle", x: 0.5, y: 0.5, guest: "فال‌اشتباه", enc: fe3, falId: validFal }),
  })
  check("M falId on non-divan kind 400", r.status === 400, r.text.slice(0, 120))

  // N. contact
  r = await jreq(GO, jar(), "/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contact: "test@example.com", message: "سلام، تماس" }) })
  check("N contact valid 200", r.status === 200 && r.body?.ok === true, r.text.slice(0, 100))
  const contactsBefore = db.prepare("SELECT COUNT(*) AS n FROM contact").get().n
  r = await jreq(GO, jar(), "/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contact: "bot", message: "spam", website: "http://x" }) })
  const contactsAfter = db.prepare("SELECT COUNT(*) AS n FROM contact").get().n
  check("N contact honeypot 200, no row added", r.status === 200 && contactsAfter === contactsBefore, `${contactsBefore} -> ${contactsAfter}`)
  r = await jreq(GO, jar(), "/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contact: "x", message: "a".repeat(1001) }) })
  check("N contact too-long message 400", r.status === 400, r.text.slice(0, 100))

  // O. image upload
  // build a small PNG in Node (1x1 red -> scale up via sharp? no: craft via canvas-free PNG is tiny; use a real photo-ish PNG from sharp in yalda node_modules)
  const { execSync: ex } = await import("node:child_process")
  ex(`node -e "const sharp=require('/home/hatch/workspace/yalda-sofreh/node_modules/sharp'); sharp({create:{width:100,height:100,channels:3,background:{r:200,g:30,b:40}}}).png().toFile('/tmp/yalda-go-test.png')"`)
  const png = readFileSync("/tmp/yalda-go-test.png")
  const iform = new FormData()
  iform.append("name", "عکسی")
  iform.append("design", "upload")
  iform.append("kdfSalt", newSalt())
  const ik = await deriveKeys("img-pass", iform.get("kdfSalt"))
  const ikp = await newKeypair(ik.wrapKey)
  iform.append("authKey", ik.authKey)
  iform.append("pubKey", ikp.pubKey)
  iform.append("wrappedKey", ikp.wrappedKey)
  iform.append("image", new Blob([png], { type: "image/png" }), "test.png")
  r = await jreq(GO, jar(), "/api/sofreh", { method: "POST", body: iform })
  check("O create sofreh with photo upload 200", r.status === 200 && !!r.body?.id, JSON.stringify(r.body)?.slice(0, 150))
  const imgSid = r.body?.id
  const imgRow = db.prepare("SELECT image FROM sofreh WHERE id = ?").get(imgSid)
  check("O stored image name is 32-hex webp", /^[a-f0-9]{32}\.webp$/.test(imgRow?.image ?? ""), imgRow?.image)
  const imgRes = await req(GO, jar(), `/api/sofreh/${imgSid}/image`)
  const imgBuf = Buffer.from(await imgRes.arrayBuffer())
  check("O GET image 200 webp magic", imgRes.status === 200 && imgRes.headers.get("content-type") === "image/webp" && imgBuf.subarray(0, 4).toString() === "RIFF" && imgBuf.subarray(8, 12).toString() === "WEBP", imgRes.status + " " + imgBuf.length + " bytes")
  writeFileSync("/tmp/yalda-go-out.webp", imgBuf)
  const dims = ex(`python3 -c "from PIL import Image; im=Image.open('/tmp/yalda-go-out.webp'); print(im.size)"`).toString().trim()
  check("O output image is 900x1200", dims === "(900, 1200)", dims)
  // sharp reference for size comparison
  ex(`node -e "const sharp=require('/home/hatch/workspace/yalda-sofreh/node_modules/sharp'); sharp('/tmp/yalda-go-test.png').rotate().resize(900,1200,{fit:'cover'}).webp({quality:80}).toFile('/tmp/yalda-sharp-out.webp')"`)
  const sharpSize = ex(`stat -c %s /tmp/yalda-sharp-out.webp`).toString().trim()
  console.log(`  INFO go webp size=${imgBuf.length} bytes, sharp q80 size=${sharpSize} bytes`)

  // Q. timing: 50 sequential placements
  const t0 = Date.now()
  for (let i = 0; i < 50; i++) {
    const e = await seal(kp.pubKey, "سرعت " + i)
    await jreq(GO, jar(), `/api/sofreh/${sid}/items`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "candle", x: 0.2, y: 0.2, guest: "سرعت" + i, enc: e }),
    })
  }
  const dt = Date.now() - t0
  console.log(`  INFO 50 placements in ${dt} ms, avg ${(dt / 50).toFixed(2)} ms/item (incl. browser-side seal)`)

  // Q2. rate limit: 21 placements from ONE ip -> 21st is 429
  let rlLast = 0
  for (let i = 0; i < 21; i++) {
    const e = await seal(kp.pubKey, "ریت " + i)
    const rr = await jreq(GO, jar(), `/api/sofreh/${sid}/items`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-real-ip": "203.0.113.99" },
      body: JSON.stringify({ kind: "candle", x: 0.2, y: 0.2, guest: "ریت" + i, enc: e }),
    })
    rlLast = rr.status
  }
  check("Q2 item rate limit: 21st placement from one IP is 429", rlLast === 429, "last=" + rlLast)

  // P. locked owner view (restart Go with real/future UNLOCK_AT)
  for (const p of procs) stop(p)
  await sleep(800)
  procs = []
  console.log("-- Go server (locked, real UNLOCK_AT) --")
  startGo(GO_LOCKED_PORT, GO_DATA, "2026-12-21T18:00:00+03:30")
  const GL = `http://127.0.0.1:${GO_LOCKED_PORT}`
  check("go locked server up", await waitUp(GL))
  const loj = jar()
  await jreq(GL, loj, `/api/sofreh/${sid}/owner/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ authKey }),
  })
  r = await jreq(GL, loj, `/api/sofreh/${sid}/owner`)
  const lockedItem = r.body?.pages?.[0]?.items?.[0]
  check("P locked owner view: unlocked=false, no enc/message", r.status === 200 && r.body?.unlocked === false && lockedItem?.enc === undefined && lockedItem?.message === undefined, JSON.stringify(lockedItem)?.slice(0, 150))
  for (const p of procs) stop(p)
  await sleep(800)
  procs = []

  // R. cross-compat Node -> Go
  console.log("-- cross-compat Node -> Go --")
  startNode(NODE_PORT, NODE_DATA, PAST_UNLOCK)
  const NODE = `http://127.0.0.1:${NODE_PORT}`
  check("node server up", await waitUp(NODE))
  const npw = "node-pass-1"
  const nsalt = newSalt()
  const nkeys = await deriveKeys(npw, nsalt)
  const nkp = await newKeypair(nkeys.wrapKey)
  const nform = new FormData()
  nform.append("name", "نودی")
  nform.append("design", "kashan")
  nform.append("kdfSalt", nsalt)
  nform.append("authKey", nkeys.authKey)
  nform.append("pubKey", nkp.pubKey)
  nform.append("wrappedKey", nkp.wrappedKey)
  r = await jreq(NODE, jar(), "/api/sofreh", { method: "POST", body: nform })
  check("R Node creates sofreh 200", r.status === 200 && !!r.body?.id, JSON.stringify(r.body)?.slice(0, 120))
  const nid = r.body?.id
  const nenc = await seal(nkp.pubKey, "نامه از نود")
  r = await jreq(NODE, jar(), `/api/sofreh/${nid}/items`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "pomegranate", x: 0.5, y: 0.5, guest: "نودی‌مهمان", enc: nenc }),
  })
  check("R Node places sealed item 200", r.status === 200, r.text.slice(0, 120))
  for (const p of procs) stop(p)
  await sleep(1000)
  procs = []
  startGo(GO_PORT, NODE_DATA, PAST_UNLOCK)
  check("go server up on Node DATA_DIR", await waitUp(GO))
  r = await jreq(GO, jar(), `/api/sofreh/${nid}`)
  check("R Go reads Node sofreh 200", r.status === 200 && r.body?.sofreh?.name === "نودی", r.text.slice(0, 150))
  const roj = jar()
  r = await jreq(GO, roj, `/api/sofreh/${nid}/owner/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ authKey: nkeys.authKey }),
  })
  check("R Go owner login on Node sofreh 200", r.status === 200, r.text.slice(0, 120))
  r = await jreq(GO, roj, `/api/sofreh/${nid}/owner`)
  const rOpened = r.status === 200 ? await openMsg(nkp.priv, r.body.pages[0].items[0].enc) : null
  check("R Go owner view decrypts Node-sealed 'نامه از نود'", rOpened === "نامه از نود", String(rOpened))
  for (const p of procs) stop(p)
  await sleep(1000)
  procs = []

  // S. cross-compat Go -> Node
  console.log("-- cross-compat Go -> Node --")
  startGo(GO_PORT, NODE_DATA, PAST_UNLOCK)
  check("go server up again", await waitUp(GO))
  const gpw = "go-pass-2"
  const gsalt = newSalt()
  const gkeys = await deriveKeys(gpw, gsalt)
  const gkp = await newKeypair(gkeys.wrapKey)
  const gform = new FormData()
  gform.append("name", "گویی")
  gform.append("design", "termeh")
  gform.append("kdfSalt", gsalt)
  gform.append("authKey", gkeys.authKey)
  gform.append("pubKey", gkp.pubKey)
  gform.append("wrappedKey", gkp.wrappedKey)
  r = await jreq(GO, jar(), "/api/sofreh", { method: "POST", body: gform })
  check("S Go creates sofreh 200", r.status === 200 && !!r.body?.id, JSON.stringify(r.body)?.slice(0, 120))
  const gid = r.body?.id
  const genc = await seal(gkp.pubKey, "نامه از گو")
  r = await jreq(GO, jar(), `/api/sofreh/${gid}/items`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "candle", x: 0.5, y: 0.5, guest: "گو‌مهمان", enc: genc }),
  })
  check("S Go places sealed item 200", r.status === 200, r.text.slice(0, 120))
  for (const p of procs) stop(p)
  await sleep(1000)
  procs = []
  startNode(NODE_PORT, NODE_DATA, PAST_UNLOCK)
  check("node server up on same DATA_DIR", await waitUp(NODE))
  const soj = jar()
  r = await jreq(NODE, soj, `/api/sofreh/${gid}/owner/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ authKey: gkeys.authKey }),
  })
  check("S Node owner login on Go sofreh 200", r.status === 200, r.text.slice(0, 120))
  r = await jreq(NODE, soj, `/api/sofreh/${gid}/owner`)
  const sOpened = r.status === 200 ? await openMsg(gkp.priv, r.body.pages[0].items[0].enc) : null
  check("S Node owner view decrypts Go-sealed 'نامه از گو'", sOpened === "نامه از گو", String(sOpened))
  // guest page renders (server component reads DB directly)
  const pageRes = await fetch(NODE + `/s/${gid}`)
  const pageHtml = await pageRes.text()
  check("S Node guest page renders Go sofreh 200", pageRes.status === 200 && pageHtml.includes("گویی"), pageRes.status + " " + pageHtml.slice(0, 200))

  for (const p of procs) stop(p)
  console.log(`\nRESULT: ${pass} pass, ${fail} fail${fail ? " — " + failures.join("; ") : ""}`)
  process.exit(fail ? 1 : 0)
}

main().catch((e) => { console.error("TEST CRASH", e); for (const p of procs) stop(p); process.exit(2) })
