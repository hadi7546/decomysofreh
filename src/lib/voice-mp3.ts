// Voice messages are recorded as webm/opus (or m4a on Safari), and a
// webm file embedded in a PDF has no player association in most PDF
// readers / phone OSes, so the attachment simply would not open.
// Before embedding, transcode to MP3 on the owner's device: decode
// with WebAudio, encode mono 64kbps with lamejs. The encoder is
// lazy-loaded so it only ships to owners who export a PDF with media.

const KBPS = 64
const CHUNK = 1152 // one MP3 frame of samples

let ctx: AudioContext | null = null

function audioContext(): AudioContext | null {
  const Ctor = window.AudioContext || (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  ctx ??= new Ctor()
  return ctx
}

// Returns MP3 bytes, or null when decoding/encoding fails (caller
// falls back to embedding the original recording).
export async function voiceToMp3(blob: Blob): Promise<Uint8Array | null> {
  try {
    const ac = audioContext()
    if (!ac) return null
    const buffer = await ac.decodeAudioData(await blob.arrayBuffer())
    if (!buffer.length) return null
    const { Mp3Encoder } = await import("@breezystack/lamejs")
    const encoder = new Mp3Encoder(1, buffer.sampleRate, KBPS)
    // Downmix to mono: voice notes are speech, stereo buys nothing.
    const channels: Float32Array[] = []
    for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c))
    const parts: Uint8Array[] = []
    const samples = new Int16Array(CHUNK)
    let chunks = 0
    for (let off = 0; off < buffer.length; off += CHUNK) {
      const n = Math.min(CHUNK, buffer.length - off)
      for (let i = 0; i < n; i++) {
        let v = 0
        for (const ch of channels) v += ch[off + i]
        v /= channels.length
        samples[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)))
      }
      const encoded = encoder.encodeBuffer(n === CHUNK ? samples : samples.subarray(0, n))
      if (encoded.length) parts.push(encoded)
      // An 8-minute voice note is ~20k frames; yield now and then so
      // the export dialog stays responsive on a phone.
      if (++chunks % 400 === 0) await new Promise((r) => setTimeout(r, 0))
    }
    const tail = encoder.flush()
    if (tail.length) parts.push(tail)
    if (!parts.length) return null
    const total = parts.reduce((sum, p) => sum + p.length, 0)
    const out = new Uint8Array(total)
    let at = 0
    for (const p of parts) {
      out.set(p, at)
      at += p.length
    }
    return out
  } catch {
    return null
  }
}
