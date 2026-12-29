import assert from "node:assert/strict"
import { setImmediate } from "node:timers/promises"
import { test } from "node:test"

import { AttachmentCache } from "../src/components/owner/attachment-cache.ts"
import { checkUsername } from "../src/hooks/use-username-availability.ts"

test("shares a download and decryption when a preview joins an export", async (t) => {
  const create = t.mock.method(URL, "createObjectURL", () => "blob:attachment")
  const revoke = t.mock.method(URL, "revokeObjectURL", () => {})
  const cache = new AttachmentCache()
  cache.retain(new Set(["voice"]))
  const { promise, resolve } = Promise.withResolvers()
  const fetchBlob = t.mock.fn(() => promise)
  const exporting = cache.load("voice", fetchBlob)
  assert.equal(cache.getSnapshot().size, 0)
  const preview = cache.load("voice", fetchBlob, { preview: true })
  assert.equal(preview, exporting)
  assert.equal(cache.getSnapshot().has("voice"), true)
  assert.equal(cache.getSnapshot().get("voice"), undefined)

  const blob = new Blob(["voice"])
  resolve(blob)
  assert.equal(await exporting, blob)
  assert.equal(await cache.load("voice", fetchBlob), blob)
  assert.equal(fetchBlob.mock.callCount(), 1)
  assert.equal(create.mock.callCount(), 1)
  assert.equal(cache.getSnapshot().get("voice"), "blob:attachment")
  cache.retain(new Set())
  assert.equal(cache.getSnapshot().size, 0)
  assert.deepEqual(revoke.mock.calls.map((call) => call.arguments), [["blob:attachment"]])
})

test("aborts stale downloads and ignores decryption results after replacement", async (t) => {
  const create = t.mock.method(URL, "createObjectURL", () => "blob:attachment")
  const fail = t.mock.fn()
  const cache = new AttachmentCache()
  cache.retain(new Set(["original"]))
  const { promise, resolve } = Promise.withResolvers()
  let signal
  const pending = cache.load("original", (s) => {
    signal = s
    return promise
  }, { preview: true, onError: fail })
  await Promise.resolve()
  cache.retain(new Set(["replacement"]))
  assert.equal(signal.aborted, true)
  resolve(new Blob(["stale"]))
  assert.equal(await pending, null)
  assert.equal(cache.getSnapshot().size, 0)
  assert.equal(create.mock.callCount(), 0)
  assert.equal(fail.mock.callCount(), 0)
  assert.equal(await cache.load("original", () => { throw new Error("should not load removed items") }), null)
})

test("retries after failure and releases completed exports without previews", async (t) => {
  const cache = new AttachmentCache()
  cache.retain(new Set(["image"]))
  const fail = t.mock.fn()
  const preview = cache.load("image", () => { throw new Error("offline") }, { preview: true })
  assert.equal(cache.load("image", () => new Blob(), { preview: true, onError: fail }), preview)
  assert.equal(await preview, null)
  assert.equal(fail.mock.callCount(), 1)
  assert.equal(cache.getSnapshot().has("image"), false)

  const download = t.mock.fn(async () => new Blob())
  await cache.load("image", download)
  assert.equal(cache.getSnapshot().size, 0)
  await cache.load("image", download, { preview: true })
  assert.equal(download.mock.callCount(), 2)
  assert.match(cache.getSnapshot().get("image"), /^blob:/)
  cache.retain(new Set())
})

test("cancels debounced checks and ignores username results already in flight", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const first = Promise.withResolvers()
  const second = Promise.withResolvers()
  const fetchUsername = t.mock.method(globalThis, "fetch", (url) => url.endsWith("first") ? first.promise : second.promise)
  const result = t.mock.fn()

  checkUsername("skipped", result)()
  t.mock.timers.tick(350)
  assert.equal(fetchUsername.mock.callCount(), 0)

  const cancel = checkUsername("first", result)
  t.mock.timers.tick(350)
  assert.equal(fetchUsername.mock.calls[0].arguments[1].signal.aborted, false)
  cancel()
  assert.equal(fetchUsername.mock.calls[0].arguments[1].signal.aborted, true)
  const cancelSecond = checkUsername("second", result)
  t.mock.timers.tick(350)
  second.resolve(Response.json({ available: true }))
  await setImmediate()
  first.resolve(Response.json({ valid: true }))
  await setImmediate()
  cancelSecond()
  assert.deepEqual(result.mock.calls.map((call) => call.arguments), [["available"]])
})
