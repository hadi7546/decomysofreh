import { boardCacheBust } from "@/lib/board-cache"
import { guestId } from "@/lib/cookies"
import { hashToken, moveItem } from "@/lib/db"
import { bad, rateLimited } from "@/lib/guard"
import { readJsonCapped } from "@/lib/body"

// Move your own item within 60 seconds of placing it. Position only: kind,
// message and file never change, and the window runs from the original
// placement and never extends, even after a successful move.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (rateLimited(req, "move", 20)) return bad("چند دقیقه صبر کن و دوباره امتحان کن.", 429)
  const capped = await readJsonCapped(req)
  if (!capped.ok) return bad(capped.tooLarge ? "پیام خیلی بلنده." : "درخواست نامعتبره.", capped.tooLarge ? 413 : 400)
  const b = capped.value as Record<string, unknown> | null
  if (!b || typeof b !== "object") return bad("درخواست نامعتبره.")
  const { x, y } = b as { x: unknown; y: unknown }
  if (typeof x !== "number" || typeof y !== "number" || x < 0 || x > 1 || y < 0 || y > 1) return bad("جای نامعتبر.")
  const guestCookie = guestId(req)
  const r = moveItem(id, hashToken(guestCookie.id), x, y)
  if (!r.ok) {
    if (r.reason === "missing") return bad("این چیزی پیدا نشد.", 404)
    if (r.reason === "forbidden") return bad("این مال تو نیست.", 403)
    return bad("فرصت جابه‌جا کردن تموم شده.", 410)
  }
  boardCacheBust(r.sofrehId)
  return Response.json({ x: r.x, y: r.y })
}
