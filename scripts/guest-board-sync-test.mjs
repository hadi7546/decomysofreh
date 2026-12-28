import assert from "node:assert/strict"
import test from "node:test"

import { createBoardRequests } from "../src/components/guest/board-requests.ts"

function boardResponse(itemIds, etag) {
  return Response.json({ pages: [{ id: "board", items: itemIds.map((id) => ({ id })) }] }, {
    headers: { ETag: etag },
  })
}

test("conditional refresh skips 304 bodies and tracks the latest accepted ETag", async () => {
  const requests = createBoardRequests("board", '"bootstrap"')
  const seen = []
  const update = (pages) => seen.push(pages.map((page) => page.items.map((item) => item.id)))
  const signal = new AbortController().signal

  const calls = []
  let parsed304 = false
  await requests.refresh(signal, update, async (url, options) => {
    calls.push({ url, options })
    return {
      status: 304,
      json: () => { parsed304 = true },
    }
  })
  assert.equal(calls[0].url, "/api/sofreh/board/items")
  assert.equal(calls[0].options.cache, "no-store")
  assert.equal(calls[0].options.headers["If-None-Match"], '"bootstrap"')
  assert.equal(parsed304, false)
  assert.deepEqual(seen, [])

  await requests.refresh(signal, update, async () => boardResponse(["first"], '"fresh"'))
  assert.deepEqual(seen, [[["first"]]])
  await requests.refresh(signal, update, async (url, options) => {
    calls.push({ url, options })
    return new Response(null, { status: 304 })
  })
  assert.equal(calls[1].options.headers["If-None-Match"], '"fresh"')
  assert.equal(seen.length, 1)
})

test("a poll that finishes after a mutation cannot restore its old snapshot or ETag", async () => {
  const requests = createBoardRequests("board", '"bootstrap"')
  const signal = new AbortController().signal
  let resolveBody
  let readSignal
  let markBodyRead
  const bodyRead = new Promise((resolve) => { markBodyRead = resolve })
  let staleApplied = false
  const pending = requests.refresh(signal, () => { staleApplied = true }, async (_, options) => {
    readSignal = options.signal
    return {
      status: 200,
      ok: true,
      headers: new Headers({ ETag: '"stale"' }),
      json: () => {
        markBodyRead()
        return new Promise((resolve) => { resolveBody = resolve })
      },
    }
  })
  await bodyRead

  const mutation = requests.beginMutation()
  assert.ok(mutation)
  assert.equal(readSignal.aborted, true)
  assert.equal(requests.beginMutation(), null)
  let polledDuringMutation = false
  await requests.refresh(signal, () => {}, async () => { polledDuringMutation = true })
  assert.equal(polledDuringMutation, false)
  mutation.finish()
  resolveBody({ pages: [{ id: "board", items: [{ id: "deleted" }] }] })
  await pending
  assert.equal(staleApplied, false)

  let current
  let headers
  await requests.refresh(signal, (pages) => { current = pages }, async (_, options) => {
    headers = options.headers
    return boardResponse(["kept"], '"fresh"')
  })
  assert.equal(headers, undefined)
  assert.deepEqual(current[0].items, [{ id: "kept" }])
})

test("disposing a board aborts old work without transferring validators to the next board", async () => {
  const old = createBoardRequests("old", '"old"')
  const active = old.beginMutation()
  old.dispose()
  assert.equal(active.signal.aborted, true)

  const next = createBoardRequests("next", '"new"')
  const signal = new AbortController()
  let updated = false
  let call
  await next.refresh(signal.signal, () => { updated = true }, async (url, options) => {
    call = { url, options }
    signal.abort()
    return boardResponse(["ignored"], '"ignored"')
  })
  assert.equal(call.url, "/api/sofreh/next/items")
  assert.equal(call.options.headers["If-None-Match"], '"new"')
  assert.equal(call.options.signal.aborted, true)
  assert.equal(updated, false)
})
