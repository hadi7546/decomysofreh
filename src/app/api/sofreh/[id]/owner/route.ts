import { UNLOCK_AT } from "@/lib/config"
import { OWNER_COOKIE, readCookie } from "@/lib/cookies"
import { getSofreh, hasSession, ownerItems } from "@/lib/db"
import { bad } from "@/lib/guard"

const noStore = { "Cache-Control": "no-store" }

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const sofreh = getSofreh(id)
  if (!sofreh || !hasSession(id, readCookie(req, OWNER_COOKIE))) return Response.json({ error: "وارد نشده‌ای." }, { status: 401, headers: noStore })
  const unlocked = Date.now() >= UNLOCK_AT
  const items = ownerItems(id).map(({ message, fal_id, ...i }) => (unlocked ? { ...i, message, falId: fal_id } : i))
  return Response.json({ sofreh, unlockAt: UNLOCK_AT, unlocked, items }, { headers: noStore })
}
