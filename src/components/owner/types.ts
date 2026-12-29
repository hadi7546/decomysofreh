import type { PublicItem, Sofreh } from "@/lib/catalog"
import type { AudioEnc, FileEnc, Sealed, VideoEnc } from "@/lib/e2e"

export type OwnerItem = PublicItem & {
  message?: string
  messageAppend?: string
  enc?: Sealed | null
  encAppend?: Sealed[] | null
  falId?: number | null
  videoEnc?: VideoEnc | null
  audioEnc?: AudioEnc | null
  fileEnc?: FileEnc | null
}

export type OwnerData = {
  sofreh: Sofreh
  unlockAt: number
  unlocked: boolean
  pages: { sofreh: Sofreh; items: OwnerItem[] }[]
  keys: { kdfSalt: string; wrappedKey: string }
}

// The photo is rendered on the PDF page; other media go into attachments.
export type PdfMedia = {
  photo: Blob | null
  files: { name: string; mime: string; data: Uint8Array; desc: string }[]
  failed: number
}

export const isImageName = (name: string) => /\.(jpe?g|png|gif|webp|avif|bmp|ico)$/i.test(name)
