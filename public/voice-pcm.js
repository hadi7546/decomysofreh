// Mono PCM for browsers that support microphone capture but lack MediaRecorder.
// Keep the sample buffer local to the audio thread until the take is complete.
class VoicePCM extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    this.buffer = new ArrayBuffer(processorOptions.maxBytes)
    this.view = new DataView(this.buffer)
    this.offset = 44
    this.port.onmessage = () => this.finish()
  }

  finish() {
    if (!this.buffer) return
    const view = this.view
    const label = (offset, text) => {
      for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
    }
    label(0, "RIFF")
    view.setUint32(4, this.offset - 8, true)
    label(8, "WAVEfmt ")
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true) // PCM
    view.setUint16(22, 1, true) // mono
    view.setUint32(24, sampleRate, true)
    view.setUint32(28, sampleRate * 2, true)
    view.setUint16(32, 2, true)
    view.setUint16(34, 16, true)
    label(36, "data")
    view.setUint32(40, this.offset - 44, true)
    this.port.postMessage(new Uint8Array(this.buffer, 0, this.offset), [this.buffer])
    this.buffer = null
  }

  process(inputs) {
    if (!this.buffer) return false
    const samples = inputs[0][0]
    if (!samples) return true
    const previous = this.offset
    for (const sample of samples) {
      this.view.setInt16(this.offset, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true)
      this.offset += 2
      if (this.offset === this.buffer.byteLength) {
        this.finish()
        return false
      }
    }
    if ((previous >> 13) !== (this.offset >> 13)) this.port.postMessage(this.offset)
    return true
  }
}
registerProcessor("voice-pcm", VoicePCM)
