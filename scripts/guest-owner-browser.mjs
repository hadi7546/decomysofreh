// Node 22.18+, Playwright and the selected browser (BROWSER=chromium|firefox|webkit). Run against a standalone Next build
// with static/public assets copied in and BACKEND_URL=http://127.0.0.1:39751.
// Set SOFREH_SERVER to a compiled backend binary. See the verification report.
import assert from "node:assert/strict"
import { createServer } from "node:https"
import { request } from "node:http"
import { once } from "node:events"
import { execFileSync, spawn } from "node:child_process"
import { createRequire } from "node:module"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"
import { join, resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { deriveKeys, newKeypair, newSalt } from "../src/lib/e2e.ts"

const playwright = createRequire(import.meta.url)("playwright")
const engine = process.env.BROWSER ?? "chromium"
assert.ok(["chromium", "firefox", "webkit"].includes(engine))
const api = "http://127.0.0.1:39751"
const next = "http://127.0.0.1:39752"
const site = "https://127.0.0.1:39753"
const password = "browser-fixture-only"
const message = "A private greeting"
const edited = "یلدا مبارک — edited"
const env = { PATH: process.env.PATH, HOSTNAME: "127.0.0.1", HOST: "127.0.0.1", NEXT_TELEMETRY_DISABLED: "1" }
assert.ok(process.env.SOFREH_SERVER, "Set SOFREH_SERVER to the Go server binary")
const binary = resolve(process.env.SOFREH_SERVER)
for (const url of [api, next]) {
  assert.equal(await fetch(url).catch(() => null), null, "Test address already in use: " + url)
}
const data = await mkdtemp(join(tmpdir(), "sofreh-browser-"))
const children = []
let browser
// WebKit needs TLS for Secure __Host- cookies even on loopback.
const tls = createServer()
async function startTLS() {
  const key = join(data, "key.pem"),
    cert = join(data, "cert.pem")
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=IP:127.0.0.1",
      "-keyout",
      key,
      "-out",
      cert,
    ],
    { stdio: "ignore" },
  )
  tls.setSecureContext({ key: await readFile(key), cert: await readFile(cert) })
  tls.on("request", (req, res) => {
    const upstream = request(
      next + req.url,
      { method: req.method, headers: { ...req.headers, "x-forwarded-proto": "https" } },
      (response) => {
        res.writeHead(response.statusCode, response.headers)
        response.pipe(res)
      },
    )
    upstream.on("error", () => res.destroy())
    req.pipe(upstream)
  })
  tls.listen(39753, "127.0.0.1")
  await once(tls, "listening")
}
async function start(command, args, options, url) {
  const child = spawn(command, args, { ...options, stdio: "inherit" })
  children.push(child)
  for (let i = 0; i < 80; i++) {
    await sleep(100)
    assert.equal(child.exitCode, null, "local service exited")
    if (await fetch(url).catch(() => null)) return
  }
  throw Error("Local server failed to start")
}
async function seed() {
  const kdfSalt = newSalt()
  const { authKey, wrapKey } = await deriveKeys(password, kdfSalt)
  const { pubKey, wrappedKey } = await newKeypair(wrapKey)
  const form = new FormData()
  for (const [k, v] of Object.entries({
    name: "هادی",
    username: "browserfixture",
    design: "qashqai",
    kdfSalt,
    authKey,
    pubKey,
    wrappedKey,
  }))
    form.set(k, v)
  const res = await fetch(api + "/api/sofreh", { method: "POST", body: form })
  assert.equal(res.status, 200)
  const { id } = await res.json()
  const url = api + "/api/sofreh/" + id + "/owner"
  const login = await fetch(url + "/login", { method: "POST", body: JSON.stringify({ authKey }) })
  assert.equal(login.status, 200)
  const language = await fetch(url + "/language", {
    method: "POST",
    headers: { cookie: login.headers.get("set-cookie").split(";")[0] },
    body: JSON.stringify({ language: "en" }),
  })
  assert.equal(language.status, 200)
  return id
}
const errors = []
async function page(mobile) {
  const p = await browser.newPage({
    viewport: { width: mobile ? 390 : 1280, height: 840 },
    isMobile: mobile && engine !== "firefox",
    hasTouch: mobile,
    ignoreHTTPSErrors: true,
    permissions: mobile && engine !== "firefox" ? ["microphone"] : [],
  })
  await p.addInitScript(() => {
    const create = URL.createObjectURL.bind(URL)
    window.blobs = new Map()
    URL.createObjectURL = (blob) => {
      const url = create(blob)
      if (blob.type.startsWith("audio/")) window.blobs.set(url, blob)
      return url
    }
  })
  p.setDefaultTimeout(6000)
  p.on("pageerror", (e) => {
    console.error(e.message)
    errors.push(e.message)
  })
  await p.route("**/*", (route) => {
    const url = new URL(route.request().url())
    // Never send a fixture visit to an external analytics service.
    if (url.origin === site && url.pathname === "/stats/script.js") {
      return route.fulfill({ contentType: "application/javascript", body: "/* local fixture */" })
    }
    if (url.origin === site) return route.continue()
    if (url.hostname === "cdn.decomysofreh.ir" && url.pathname.startsWith("/api/"))
      return route.fulfill({
        path: fileURLToPath(new URL("../backend/internal/app/designs/qashqai-540.webp", import.meta.url)),
        contentType: "image/webp",
        headers: { "Access-Control-Allow-Origin": "*" },
      })
    return route.abort()
  })
  return p
}
const button = (p, name) => p.getByRole("button", { name, exact: true }).first()
async function actionResponse(p, method, path, action) {
  const [response] = await Promise.all([
    p.waitForResponse((r) => r.request().method() === method && new URL(r.url()).pathname === path),
    action(),
  ])
  assert.equal(response.status(), 200, path)
  return response.json()
}
async function drag(p, x, y) {
  const board = p
    .locator("div.touch-none")
    .filter({ has: p.locator(".cursor-grab") })
    .last()
  await board.waitFor()
  await sleep(450)
  const box = await board.boundingBox()
  const from = await board.locator(".cursor-grab").first().boundingBox()
  // Playwright's public Touchscreen API only supports tap. Use each engine's
  // native input protocol for the full gesture (in-process Playwright 1.62).
  const cdp = engine === "chromium" ? await p.context().newCDPSession(p) : null
  const raw = cdp ? null : p._connection.toImpl(p).delegate.rawTouchscreen
  const session = cdp ?? (engine === "firefox" ? raw._client : raw._pageProxySession)
  const method = engine === "firefox" ? "Page.dispatchTouchEvent" : "Input.dispatchTouchEvent"
  await p.evaluate(() => {
    window.gesture = new Set()
    for (const name of ["pointerdown", "pointermove", "pointerup"]) {
      document.addEventListener(
        name,
        (e) => {
          if (e.pointerType === "touch" && e.isTrusted) window.gesture.add(name)
        },
        { capture: true, once: true },
      )
    }
  })
  let point
  for (let i = 0; i <= 10; i++) {
    const t = i / 10
    point = {
      x: Math.round((from.x + from.width / 2) * (1 - t) + (box.x + x * box.width) * t),
      y: Math.round((from.y + from.height / 2) * (1 - t) + (box.y + y * box.height) * t),
      ...(engine === "webkit" ? { id: 1 } : {}),
    }
    await session.send(method, { type: i ? "touchMove" : "touchStart", touchPoints: [point], modifiers: 0 })
    await sleep(20)
  }
  await session.send(method, { type: "touchEnd", touchPoints: cdp ? [] : [point], modifiers: 0 })
  await cdp?.detach()
  const gesture = await p.evaluate(() => Array.from(window.gesture))
  console.log("Touch events", gesture)
  assert.ok(["pointerdown", "pointermove", "pointerup"].every((name) => gesture.includes(name)))
  await sleep(550)
}
function position(item, x, y) {
  assert.ok(Math.abs(item.x - x) < 0.02 && Math.abs(item.y - y) < 0.02, JSON.stringify([item.x, item.y, x, y]))
}
async function record(p, edit) {
  await button(p, edit ? "Record again" : "Record a voice message").tap()
  const submit = button(p, edit ? "Save" : "Place it on the sofreh")
  await p.waitForFunction(() => !!window.allowMic)
  assert.ok(await submit.isDisabled(), "submission during microphone permission")
  await p.evaluate(() => window.allowMic())
  await button(p, "Stop").waitFor()
  assert.ok(await submit.isDisabled(), "submission during recording")
  await sleep(edit ? 1700 : 950)
  await button(p, "Stop").tap()
  await p.waitForFunction(() => !!window.finishCheck)
  assert.ok(await submit.isDisabled(), "submission before recording validation")
  await p.evaluate(() => window.finishCheck())
  const preview = p.locator("audio:visible").first()
  await preview.waitFor()
  assert.ok(await p.evaluate(() => window.tracks.length > 0 && window.tracks.every((t) => t.readyState === "ended")))
  return preview.evaluate(async (a) => Array.from(new Uint8Array(await window.blobs.get(a.src).arrayBuffer())))
}
try {
  const deadline = Date.now() + 40000
  await start(
    binary,
    [],
    { env: { ...env, PORT: "39751", DATA_DIR: data, UNLOCK_AT: String(deadline) } },
    api + "/api/sofreh/missing",
  )
  const id = await seed()
  await start(
    process.execPath,
    ["server.js"],
    { cwd: process.env.NEXT_STANDALONE ?? ".next/standalone", env: { ...env, PORT: "39752", BACKEND_URL: api } },
    next + "/frontend-version",
  )
  const home = await fetch(next + "/")
  assert.equal(home.status, 200)
  const html = await home.text()
  assert.ok(html.includes("/api/design/toranj?w=1080"), "missing home board image")
  assert.ok(!html.includes("feTurbulence"), "unexpected inline carpet SVG")
  await startTLS()
  browser = await playwright[engine].launch(
    engine === "firefox"
      ? {
          firefoxUserPrefs: { "media.navigator.streams.fake": true, "media.navigator.permission.disabled": true },
        }
      : engine === "webkit"
        ? { headless: process.env.HEADED !== "1" }
        : {
            executablePath: process.env.CHROME_BIN,
            args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
          },
  )
  console.log(engine, browser.version())
  const guest = await page(true)
  await guest.addInitScript(() => {
    window.tracks = []
    // Hold only the header read, leaving MediaRecorder and its output intact.
    const read = Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer = async function () {
      if (this.size === 12)
        await new Promise((resolve) => {
          window.finishCheck = resolve
        })
      return read.call(this)
    }
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (opts) => {
      if (window.rejectMic) {
        window.rejectMic = false
        throw new DOMException("Test permission denial", "NotAllowedError")
      }
      await new Promise((resolve) => {
        window.allowMic = resolve
      })
      const stream = await get(opts)
      window.tracks.push(...stream.getTracks())
      return stream
    }
  })
  const boardURL = site + "/s/" + id
  const path = "/api/sofreh/" + id
  await guest.goto(boardURL)
  await guest.locator('script[data-website-id][src="/stats/script.js"]').waitFor({ state: "attached" })
  await button(guest, "Place something on the sofreh").tap()
  await button(guest, "Pomegranate").tap()
  await drag(guest, 0.28, 0.37)
  await button(guest, "This spot is good").tap()
  await sleep(450)
  await guest.locator("#guest").fill("Guest")
  await guest.locator("#message").fill(message)
  await button(guest, "Continue").tap()
  await guest.evaluate(() => {
    window.rejectMic = true
  })
  await button(guest, "Record a voice message").tap()
  await guest.getByText("Microphone access was denied. Allow the microphone for this site in your browser settings.", { exact: true }).first().waitFor()
  assert.ok(await button(guest, "Place it on the sofreh").isEnabled())
  // Dismissing a pending permission request must release its late stream.
  await button(guest, "Record a voice message").tap()
  await guest.waitForFunction(() => !!window.allowMic)
  await guest.keyboard.press("Escape")
  await button(guest, "Place it on the sofreh").waitFor({ state: "hidden" })
  await guest.evaluate(() => {
    window.allowMic()
    window.allowMic = null
  })
  await guest.waitForFunction(() => window.tracks.length === 1 && window.tracks[0].readyState === "ended")
  await button(guest, "This spot is good").tap()
  await guest.locator("#message").waitFor()
  assert.equal(await guest.locator("#message").inputValue(), message)
  await button(guest, "Continue").tap()
  console.log("PASS denied and abandoned microphone permission, draft retained")
  const original = await record(guest, false)
  if (Buffer.from(original).toString("ascii", 0, 4) === "RIFF")
    assert.ok(original.slice(44).some(Boolean), "empty microphone signal")
  console.log(
    "Recording",
    await guest
      .locator("audio:visible")
      .first()
      .evaluate((a) => window.blobs.get(a.src).type),
  )
  const item = await actionResponse(guest, "POST", path + "/items", () => button(guest, "Place it on the sofreh").tap())
  position(item, 0.28, 0.37)
  console.log("PASS placement and recording")
  const itemPath = "/api/item/" + item.id
  await guest.reload()
  assert.ok((await guest.context().cookies()).some((c) => c.name === "sofreh_guest" && c.secure))
  await guest.locator('a[href="/?from=' + id + '"]').first().waitFor({ state: "attached" })
  await actionResponse(guest, "POST", itemPath + "/move-start", () => button(guest, "Move it").tap())
  await drag(guest, 0.68, 0.62)
  const moved = await actionResponse(guest, "PATCH", itemPath, () => button(guest, "This spot is good").tap())
  position(moved, 0.68, 0.62)
  console.log("PASS touch move")
  await button(guest, "Edit my letter").tap()
  const text = guest.locator("#edit-message")
  await text.waitFor()
  assert.equal(await text.inputValue(), message)
  await guest.locator("#edit-guest").fill("Tara")
  await text.fill(edited)
  const replacement = await record(guest, true)
  assert.ok(replacement.length > 0 && original.length > 0 && replacement.length !== original.length)
  const saving = Promise.withResolvers()
  await guest.route(
    site + itemPath + "/letter",
    async (route) => {
      await saving.promise
      await route.continue()
    },
    { times: 1 },
  )
  const saved = await actionResponse(guest, "PATCH", itemPath + "/letter", async () => {
    await button(guest, "Save").tap()
    try {
      await guest.waitForFunction(() => document.querySelector("#edit-message")?.form.querySelector("[data-loading]"))
      await guest.keyboard.press("Escape")
      await sleep(350)
      assert.ok(await text.isVisible(), "pending edit dismissed")
    } finally {
      saving.resolve()
    }
  })
  assert.equal(saved.hasAudio, true)
  const publicBoard = await (await guest.request.get(site + path + "/items")).json()
  const stored = publicBoard.pages[0].items[0]
  position(stored, 0.68, 0.62)
  assert.equal(stored.guest, "Tara")
  assert.ok(!stored.enc && !stored.audioEnc && !stored.message)
  assert.equal(await guest.evaluate(async (url) => (await fetch(url)).status, itemPath + "/audio"), 401)
  console.log("PASS edited name, text, voice replacement and guest privacy")
  const owner = await page(process.env.MOBILE_OWNER === "1")
  const tracking = []
  owner.on("request", (req) => {
    if (new URL(req.url()).pathname.startsWith("/stats/")) tracking.push(req.url())
  })
  await owner.route(site + path + "/owner", (r) => r.fulfill({ status: 503, body: "unavailable" }), { times: 1 })
  await owner.goto(boardURL + "/owner")
  await button(owner, "تلاش دوباره").click()
  console.log("PASS owner retry after network failure")
  await owner.locator("#password").fill("incorrect-password")
  await button(owner, "ورود").click()
  await owner.locator('[aria-invalid="true"]#password').waitFor()
  await owner.locator("#password").fill(password)
  const locked = await actionResponse(owner, "GET", path + "/owner", () => button(owner, "ورود").click())
  assert.equal(locked.unlocked, false)
  const before = locked.pages[0].items[0]
  assert.ok(!before.message && !before.enc && !before.audioEnc)
  assert.equal(await owner.evaluate(async (url) => (await fetch(url)).status, itemPath + "/audio"), 404)
  console.log("PASS owner login and pre-unlock restrictions")
  await owner.bringToFront()
  const unlock = button(owner, "غروب یلدا شد، پیام‌ها رو باز کن")
  const dismiss = button(owner, /^(نه، نمی‌خوام|فهمیدم)$/)
  await dismiss.or(unlock).first().waitFor({ timeout: 45000 })
  if (await dismiss.isVisible()) {
    await dismiss.click()
    console.log("PASS dismissed optional notification prompt")
  }
  await unlock.waitFor({ timeout: 45000 })
  await unlock.click()
  await button(owner, "رد کن").click({ timeout: 12000 })
  const search = owner.getByRole("searchbox")
  await search.fill("missing text")
  await owner.getByText("پیامی پیدا نشد", { exact: true }).waitFor()
  await search.fill("edited")
  await owner.getByText(edited, { exact: true }).first().click()
  let downloads = 0
  owner.on("request", (req) => {
    if (req.url() === site + itemPath + "/audio") downloads++
  })
  await button(owner, "پخش صدا").click()
  const audio = owner.locator("audio[src^=blob]").first()
  await audio.waitFor({ state: "attached" })
  const bytes = await audio.evaluate(async (a) =>
    Array.from(new Uint8Array(await window.blobs.get(a.src).arrayBuffer())),
  )
  assert.ok(Buffer.from(bytes).equals(Buffer.from(replacement)), "owner audio differs from guest preview")
  await owner.waitForFunction(() => document.querySelector('audio[src^="blob:"]')?.ended)
  const [download] = await Promise.all([
    owner.waitForEvent("download"),
    button(owner, "دانلود صدا").click(),
  ])
  assert.deepEqual(await readFile(await download.path()), Buffer.from(replacement))
  assert.equal(downloads, 1)
  console.log("PASS exported exact recording without a second request")
  await guest.reload()
  await button(guest, /seconds/).waitFor()
  assert.equal(await button(guest, "Edit my letter").count(), 0)
  assert.equal(await guest.evaluate(async (url) => (await fetch(url)).status, itemPath + "/audio"), 401)
  if (engine === "chromium") {
    await owner.keyboard.press("Escape")
    await button(owner, "خروجی PDF نامه‌ها").click()
    await owner.getByRole("checkbox", { name: /عکس، صدا/ }).check()
    const [pdf] = await Promise.all([
      owner.waitForEvent("download", { timeout: 20000 }),
      button(owner, "ساختن PDF").click(),
    ])
    const output = await readFile(await pdf.path())
    assert.ok(output.subarray(0, 5).equals(Buffer.from("%PDF-")))
    assert.ok(output.includes(Buffer.from("/EmbeddedFile /Subtype /audio#2fmpeg")))
    assert.equal(downloads, 1)
    console.log("PASS PDF with embedded MP3 and no repeated download")
  }
  assert.deepEqual(tracking, [], "owner page requested analytics")
  assert.equal(await owner.locator("script[data-website-id]").count(), 0)
  assert.deepEqual(errors, [])
  console.log("PASS timed unlock, decrypted edited letter, exact replacement audio and playback")
} finally {
  if (browser) await browser.close()
  tls.close()
  tls.closeAllConnections()
  for (const child of children.reverse()) if (child.exitCode === null) child.kill()
  await rm(data, { recursive: true, force: true })
}
