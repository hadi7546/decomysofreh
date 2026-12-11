import { UNLOCK_AT } from "@/lib/config"
import { OWNER_COOKIE, readCookie } from "@/lib/cookies"
import { getSofreh, hasSession, ownerKeys, ownerItems, sofrehPages } from "@/lib/db"
import { bad, rateLimited } from "@/lib/guard"

const noStore = { "Cache-Control": "no-store" }

// a corrupt enc/audioEnc value must not 500 the whole owner view
const safeJson = (v: string | null) => {
  if (!v) return null
  try {
    return JSON.parse(v)
  } catch {
    return null
  }
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const sofreh = getSofreh(id)
  // legacy sofrehs must log in again once, which sets up their keys and seals old messages
  if (!sofreh || !sofreh.pubKey || !hasSession(id, readCookie(req, OWNER_COOKIE))) return Response.json({ error: "وارد نشده‌ای." }, { status: 401, headers: noStore })
  if (rateLimited(req, "owner-view", 120)) return bad("چند دقیقه صبر کن و دوباره امتحان کن.", 429)
  const unlocked = Date.now() >= UNLOCK_AT
  const pages = sofrehPages(id).map((p) => ({
    sofreh: p,
    items: ownerItems(p.id).map(({ message, enc, fal_id, audioEnc, ...i }) => (unlocked ? { ...i, enc: enc ? safeJson(enc) : null, message: enc ? undefined : message, falId: fal_id, audioEnc: audioEnc ? safeJson(audioEnc) : null } : i)),
  }))
  return Response.json({ sofreh, unlockAt: UNLOCK_AT, unlocked, pages, keys: ownerKeys(id) }, { headers: noStore })
}
