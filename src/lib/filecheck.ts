// Content checks on the first bytes of an upload, never on the extension.

// Executable or script bytes: MZ (Windows PE), ELF, Mach-O (all four
// magics plus the FAT magic), and a #! shebang.
export function isExecutableBytes(head: Uint8Array): boolean {
  if (head.length >= 2 && head[0] === 0x4d && head[1] === 0x5a) return true
  if (head.length >= 4 && head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46) return true
  if (head.length >= 4) {
    const magic = (((head[0] << 24) | (head[1] << 16) | (head[2] << 8) | head[3]) >>> 0)
    if (magic === 0xfeedface || magic === 0xfeedfacf || magic === 0xcefaedfe || magic === 0xcffaedfe || magic === 0xcafebabe) return true
  }
  if (head.length >= 2 && head[0] === 0x23 && head[1] === 0x21) return true
  return false
}

// Recorded audio containers the browser MediaRecorder can produce:
// WebM (EBML), MP4 (ftyp box), Ogg, and RIFF/WAVE.
export function looksLikeAudio(mime: string, head: Uint8Array): boolean {
  if (!mime.startsWith("audio/")) return false
  return isVideoContainer(head) || isWave(head)
}

// WebM (EBML), MP4 or MOV (ftyp), Ogg.
function isVideoContainer(head: Uint8Array): boolean {
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return true
  if (head.length >= 8 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) return true
  if (head.length >= 4 && head[0] === 0x4f && head[1] === 0x67 && head[2] === 0x67 && head[3] === 0x53) return true
  return false
}

export async function validateVideoBlob(blob: Blob): Promise<boolean> {
  return blob.type.startsWith("video/") && blob.type.length > 6 && blob.type.length <= 100 && isVideoContainer(new Uint8Array(await blob.slice(0, 8).arrayBuffer()))
}

function isWave(head: Uint8Array): boolean {
  if (head.length >= 12 && head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 && head[8] === 0x57 && head[9] === 0x41 && head[10] === 0x56 && head[11] === 0x45) return true
  return false
}

export async function validateAudioBlob(blob: Blob): Promise<boolean> {
  if (!blob.type.startsWith("audio/")) return false
  return looksLikeAudio(blob.type, new Uint8Array(await blob.slice(0, 12).arrayBuffer()))
}
