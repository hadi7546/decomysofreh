import { adminSignedIn } from "@/lib/admin"
import { setItemReported } from "@/lib/db"
import { bad } from "@/lib/guard"
import { readJsonCapped } from "@/lib/body"

// Flip an item's reported flag (dismiss a report, or report again).
// Unauthenticated callers get a plain 404, like the other admin routes.
export async function POST(req: Request) {
  if (!(await adminSignedIn())) return new Response(null, { status: 404 })
  const capped = await readJsonCapped(req)
  if (!capped.ok) return bad(capped.tooLarge ? "پیام خیلی بلنده." : "درخواست نامعتبره.", capped.tooLarge ? 413 : 400)
  const b = capped.value as Record<string, unknown> | null
  if (!b || typeof b !== "object" || typeof b.id !== "string" || b.id.length > 40 || typeof b.reported !== "boolean") return bad("درخواست نامعتبره.")
  setItemReported(b.id, b.reported)
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
}
