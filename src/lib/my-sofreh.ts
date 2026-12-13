// The sofreh saved on this device: home links to it as «سفره‌ی من».
// Creating a sofreh saves it, and so does signing in to an owner page,
// replacing whatever was saved before. Logging out of that sofreh
// removes it again.
import { CDN_BASE, type CarpetKey, type Sofreh } from "@/lib/catalog"

export type Mine = { id: string; name: string; design?: CarpetKey | "upload"; imageSrc?: string | null }

const KEY = "my-sofreh"

export function readMySofreh(): Mine | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null") as Mine | null
  } catch {
    return null
  }
}

export function saveMySofreh(mine: Mine) {
  try {
    localStorage.setItem(KEY, JSON.stringify(mine))
  } catch {}
}

// Save from a full sofreh record, as the owner page receives it.
export function saveMySofrehRecord(s: Sofreh) {
  saveMySofreh({
    id: s.id,
    name: s.name,
    design: s.design,
    imageSrc: s.image ? CDN_BASE + "/api/sofreh/" + s.id + "/image" : null,
  })
}

// Drop the saved sofreh only when it is one of these ids (the owner page
// id plus its continuation pages), so logging out of one sofreh never
// forgets a different saved one.
export function clearMySofrehIf(ids: string[]) {
  const mine = readMySofreh()
  if (mine && ids.includes(mine.id)) {
    try {
      localStorage.removeItem(KEY)
    } catch {}
  }
}
