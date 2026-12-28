import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"

function recorder(maxBytes) {
  let Processor
  const files = []
  const port = {
    postMessage: (value) => {
      if (typeof value !== "number") files.push(Buffer.from(value))
    },
  }
  runInNewContext(readFileSync(new URL("../public/voice-pcm.js", import.meta.url), "utf8"), {
    sampleRate: 16000,
    AudioWorkletProcessor: class {
      port = port
    },
    registerProcessor: (name, cls) => {
      Processor = cls
    },
  })
  return { node: new Processor({ processorOptions: { maxBytes } }), files, port }
}

test("a manual stop includes only recorded samples and clamps the waveform", () => {
  const { node, files, port } = recorder(1024)
  node.process([[new Float32Array([-2, 0, 2])]])
  port.onmessage()
  assert.equal(files.length, 1)
  const [wav] = files
  assert.equal(wav.length, 50)
  assert.equal(wav.toString("ascii", 0, 4), "RIFF")
  assert.equal(wav.readUInt32LE(4), wav.length - 8)
  assert.equal(wav.toString("ascii", 8, 16), "WAVEfmt ")
  assert.equal(wav.readUInt32LE(24), 16000)
  assert.equal(wav.readUInt32LE(40), 6)
  assert.deepEqual(
    [44, 46, 48].map((offset) => wav.readInt16LE(offset)),
    [-32767, 0, 32767],
  )
})

test("the 30-second limit finalizes exactly once below the sealed upload threshold", () => {
  const { node, files, port } = recorder(44 + 16000 * 2 * 30)
  const block = [[new Float32Array(128)]]
  for (let i = 0; i < 3750; i++) node.process(block)
  assert.equal(node.process(block), false)
  port.onmessage()
  assert.equal(files.length, 1)
  assert.equal(files[0].length, 960044)
})
