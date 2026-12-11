import { UNLOCK_AT } from "@/lib/config"
import { OWNER_COOKIE, readCookie } from "@/lib/cookies"
import { getSofreh, hasSession, ownerKeys, ownerItems, sofrehPages } from "@/lib/db"
import { bad } from "@/lib/guard"

const noStore = { "Cache-Control": "no-store" }

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const sofreh = getSofreh(id)
  // legacy sofrehs must log in again once, which sets up their keys and seals old messages
  if (!sofreh || !sofreh.pubKey || !hasSession(id, readCookie(req, OWNER_COOKIE))) return Response.json({ error: "وارد نشده‌ای." }, { status: 401, headers: noStore })
  const unlocked = Date.now() >= UNLOCK_AT
  const pages = sofrehPages(id).map((p) => ({
    sofreh: p,
    items: ownerItems(p.id).map(({ message, enc, fal_id, audioEnc, ...i }) => (unlocked ? { ...i, enc: enc ? JSON.parse(enc) : null, message: enc ? undefined : message, falId: fal_id, audioEnc: audioEnc ? JSON.parse(audioEnc) : null } : i)),
  }))
  return Response.json({ sofreh, unlockAt: UNLOCK_AT, unlocked, pages, keys: ownerKeys(id) }, { headers: noStore })
}
