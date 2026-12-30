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
const slug="admin-audit-fixture-2026"
const {scryptSync,randomBytes}=await import("node:crypto")
const salt=randomBytes(16)
const env = { ADMIN_PATH:slug, ADMIN_PASSWORD_HASH:"scrypt$"+salt.toString("hex")+"$"+scryptSync(password,salt,32).toString("hex"), PATH: process.env.PATH, HOSTNAME: "127.0.0.1", HOST: "127.0.0.1", NEXT_TELEMETRY_DISABLED: "1" }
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
  return id
}
const errors = []
async function page(mobile) {
  const p = await browser.newPage({
    viewport: { width: mobile ? 390 : 1280, height: 840 },
    isMobile: mobile && engine !== "firefox",
    hasTouch: mobile,
    ignoreHTTPSErrors: true,
  })
  p.setDefaultTimeout(12000)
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
try {
  const deadline = Date.now() + 40000
  await start(
    binary,
    [],
    { env: { ...env, PORT: "39751", DATA_DIR: data, UNLOCK_AT: String(deadline) } },
    api + "/api/sofreh/missing",
  )
  const id = await seed()
  const {DatabaseSync}=await import("node:sqlite")
  const db=new DatabaseSync(join(data,"sofreh.db"))
  for(let i=0;i<17;i++)db.prepare("INSERT INTO contact (id,contact,message,created_at,sender_hash) VALUES (?,?,?,?,?)").run(String(i).padStart(24,"0"),"guest"+i,"سلام، چطور می‌تونم لینک سفره‌ام رو پیدا کنم؟",Date.now()-i*60000,"user"+i)
  db.prepare("INSERT INTO paid_order(id,code,token_hash,sofreh_id,group_id,kind,amount,guest_hash,status,created_at) VALUES('order','FIXTURE42','hash',?,?,'gift',100,'g','pending',1)").run(id,id)
  db.close()
  await start(
    process.execPath,
    ["server.js"],
    { cwd: process.env.NEXT_STANDALONE ?? ".next/standalone", env: { ...env, PORT: "39752", BACKEND_URL: api } },
    next + "/frontend-version",
  )
  await startTLS()
  browser = await playwright[engine].launch(engine === "chromium" ? { executablePath: process.env.CHROME_BIN } : {})
  const root = site + "/" + slug
  async function login(p, username = "") {
    await p.goto(root)
    await p.locator("form button:enabled:not([aria-controls])").waitFor()
    if (username) await p.locator("#admin-username").fill(username)
    await p.locator("#admin-password").fill(password)
    await button(p,"ورود").click()
    await p.locator("nav").first().waitFor({state:"attached"})
  }
  async function fits(p) {
    await p.evaluate(() => document.fonts.ready)
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1),p.url())
  }
  const p = await page(false)
  await login(p)
  await p.getByLabel("صف رسیدگی").waitFor()
  await fits(p)
  const go = key => p.locator(`aside a[href="/${slug}/${key}"]`).click()
  async function lookup(text, expected) {
    await p.keyboard.press("Control+k")
    const input = p.getByRole("dialog").getByRole("combobox")
    await input.fill(text)
    await p.getByRole("dialog").getByRole("option",{name:expected}).first().waitFor()
    await input.press("Enter")
  }
  await lookup("browserfixture",/browserfixture/)
  await p.locator("main input[type=search]:visible").first().waitFor()
  await p.waitForFunction(id => Array.from(document.querySelectorAll("main input")).some(i => i.value === id), id)
  await lookup("FIXTURE42",/FIXTURE42/)
  await p.getByText("FIXTURE42",{exact:false}).first().waitFor()
  assert.equal(await p.locator("#paid-orders-search").inputValue(),"FIXTURE42")
  console.log("keyboard search passed")
  await go("contacts")
  await p.locator('main a[href*="/contacts/"]').first().click()
  await p.locator("summary").filter({hasText:"یادداشت داخلی"}).click()
  await p.getByLabel("یادداشت داخلی",{exact:true}).fill("fixture-note")
  await button(p,"ذخیرهٔ پیگیری").click()
  await p.getByText("fixture-note",{exact:true}).waitFor({state:"attached"})
  await go("settings")
  const video = p.getByRole("switch",{name:"پیام ویدیویی روی سفره"})
  const initial = await video.getAttribute("aria-checked")
  const changed = p.waitForResponse(r => r.url().endsWith("/admin/video"))
  await video.click()
  assert.equal((await changed).status(),200)
  await go("contacts")
  await go("settings")
  assert.notEqual(await video.getAttribute("aria-checked"),initial)
  const confirm = async () => {
    await p.locator("dialog input[type=password]").fill(password)
    await button(p,"تأیید تغییر").click()
    await p.locator("dialog").waitFor({state:"detached"})
  }
  await p.getByLabel("نام کاربری ادمین").fill("deskhelper")
  await p.getByLabel("رمز ادمین").fill(password)
  await p.getByLabel("نقش جدید").selectOption("support")
  await button(p,"ساختن ادمین").click()
  await confirm()
  await p.getByText("@deskhelper").waitFor()
  const mobile = await page(true)
  await login(mobile,"deskhelper")
  await mobile.waitForURL(root+"/contacts")
  await mobile.locator("main li a").first().waitFor()
  await fits(mobile)
  await button(mobile,"بیشتر").tap()
  assert.equal(await mobile.getByRole("option",{name:"تنظیمات"}).count(),0)
  await mobile.keyboard.press("Escape")
  await mobile.goto(root+"/settings")
  await mobile.waitForURL(root+"/contacts")
  assert.equal(await mobile.evaluate(async () => (await fetch("/api/admin/accounts")).status),404)
  await button(p,"نشست‌ها").click()
  await button(p,"پایان نشست").click()
  await confirm()
  await mobile.reload()
  await mobile.locator("#admin-password").waitFor()
  await button(p,"تاریخچه").click()
  await p.getByText("ساخت حساب",{exact:true}).waitFor()
  console.log("tickets, video, role gating, mobile, session revocation and audit passed")
  for (const width of [1280,390]) {
    await p.setViewportSize({width,height:820})
    for (const key of ["","contacts","orders","sofrehs","paid","settings","users"]) {
      await p.goto(root+(key?"/"+key:""))
      await p.locator("main").waitFor()
      await p.waitForLoadState("networkidle")
      await fits(p)
    }
  }
  assert.deepEqual(errors,[])
  console.log(engine,"admin passed")
} finally {
  if (browser) await browser.close()
  tls.close()
  tls.closeAllConnections()
  for (const child of children.reverse()) if (child.exitCode === null) child.kill()
  await rm(data, { recursive: true, force: true })
}
