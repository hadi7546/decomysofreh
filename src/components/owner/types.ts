import { type PublicItem, type Sofreh } from "@/lib/catalog"
import { type AudioEnc, type FileEnc, type Sealed } from "@/lib/e2e"

export type OwnerItem = PublicItem & { message?: string; messageAppend?: string; enc?: Sealed | null; encAppend?: Sealed[] | null; falId?: number | null; audioEnc?: AudioEnc | null; fileEnc?: FileEnc | null }

export type OwnerData = { sofreh: Sofreh; unlockAt: number; unlocked: boolean; pages: { sofreh: Sofreh; items: OwnerItem[] }[]; keys: { kdfSalt: string; wrappedKey: string } }
