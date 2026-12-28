import assert from "node:assert/strict"
import { setImmediate } from "node:timers/promises"
import { test } from "node:test"
import { BlobUrlCache } from "../src/lib/blob-url-cache.ts"
import { checkUsername } from "../src/hooks/use-username-availability.ts"

test("deduplicates attachment work and revokes URLs when items or sessions change", async (t) => {
  const create = t.mock.method(URL, "createObjectURL", () => "blob:attachment")
  const revoke = t.mock.method(URL, "revokeObjectURL", () => {})
  const cache = new BlobUrlCache()
  cache.retain(new Set(["voice", "file"]))
  const { promise, resolve } = Promise.withResolvers()
  let signal
  const fetchBlob = t.mock.fn((s) => {
    signal = s
    return promise
  })
  const fail = t.mock.fn()
  const pendingVoice = cache.load("voice", fetchBlob, fail)
  await cache.load("voice", fetchBlob, fail)
  assert.equal(fetchBlob.mock.callCount(), 1)
  assert.equal(cache.getSnapshot().has("voice"), true)
  assert.equal(cache.getSnapshot().get("voice"), undefined)

  await cache.load("file", async () => new Blob(["file"]), fail)
  assert.equal(cache.getSnapshot().get("file"), "blob:attachment")
  cache.retain(new Set(["file", "voice-replacement"]))
  assert.equal(signal.aborted, true)
  resolve(new Blob(["stale voice"]))
  await pendingVoice
  assert.equal(cache.getSnapshot().has("voice"), false)
  assert.equal(create.mock.callCount(), 1)
  assert.equal(fail.mock.callCount(), 0)
  assert.equal(revoke.mock.callCount(), 0)

  cache.retain(new Set())
  assert.equal(cache.getSnapshot().size, 0)
  assert.deepEqual(revoke.mock.calls.map((call) => call.arguments), [["blob:attachment"]])
})

test("allows a failed attachment to be retried", async (t) => {
  const cache = new BlobUrlCache()
  cache.retain(new Set(["image"]))
  const fail = t.mock.fn()
  await cache.load("image", async () => { throw new Error("offline") }, fail)
  assert.equal(fail.mock.callCount(), 1)
  assert.equal(cache.getSnapshot().has("image"), false)
  await cache.load("image", async () => new Blob(), fail)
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
