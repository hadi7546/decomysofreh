import { readJsonCapped } from "@/lib/body"
import { OWNER_COOKIE, readCookie } from "@/lib/cookies"
import { getSofreh, hasSession, setHideNames } from "@/lib/db"
import { bad, rateLimited } from "@/lib/guard"
import { boardCacheBust } from "@/lib/board-cache"

// Owner toggle: hide guest names from everyone on the guest page.
// Owner-session only, same 401 convention as the owner view.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!getSofreh(id) || !hasSession(id, readCookie(req, OWNER_COOKIE)))
    return Response.json({ error: "وارد نشده‌ای." }, { status: 401, headers: { "Cache-Control": "no-store" } })
  if (rateLimited(req, "owner-settings", 60)) return bad("چند دقیقه صبر کن و دوباره امتحان کن.", 429)
  const capped = await readJsonCapped(req)
  if (!capped.ok) return bad(capped.tooLarge ? "پیام خیلی بلنده." : "درخواست نامعتبره.", capped.tooLarge ? 413 : 400)
  const b = capped.value as Record<string, unknown> | null
  if (!b || typeof b !== "object" || typeof b.hideNames !== "boolean") return bad("درخواست نامعتبره.")
  const hideNames = setHideNames(id, b.hideNames)
  boardCacheBust(id)
  return Response.json({ ok: true, hideNames }, { headers: { "Cache-Control": "no-store" } })
}
