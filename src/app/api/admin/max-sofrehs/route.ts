import { adminSignedIn } from "@/lib/admin"
import { logicalSofrehCount, maxSofrehs, setSetting } from "@/lib/db"
import { bad } from "@/lib/guard"
import { readJsonCapped } from "@/lib/body"

// Admin-editable sofreh cap (default 3000; 0 = unlimited), so the cap can be
// raised without a deploy. Unauthenticated callers get a plain 404, like the
// other admin routes.
export async function POST(req: Request) {
  if (!(await adminSignedIn())) return new Response(null, { status: 404 })
  const capped = await readJsonCapped(req)
  if (!capped.ok) return bad(capped.tooLarge ? "پیام خیلی بلنده." : "درخواست نامعتبره.", capped.tooLarge ? 413 : 400)
  const b = capped.value as Record<string, unknown> | null
  if (!b || typeof b !== "object" || typeof b.max !== "number" || !Number.isInteger(b.max) || b.max < 0 || b.max > 1_000_000) return bad("درخواست نامعتبره.")
  setSetting("max_sofrehs", String(b.max))
  return Response.json({ ok: true, max: maxSofrehs(), count: logicalSofrehCount() }, { headers: { "Cache-Control": "no-store" } })
}
