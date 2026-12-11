import { adminSignedIn } from "@/lib/admin"
import { markAllContactsRead, setContactRead } from "@/lib/db"
import { bad } from "@/lib/guard"
import { readJsonCapped } from "@/lib/body"

export async function POST(req: Request) {
  if (!(await adminSignedIn())) return new Response(null, { status: 404 })
  const capped = await readJsonCapped(req)
  if (!capped.ok) return bad(capped.tooLarge ? "پیام خیلی بلنده." : "درخواست نامعتبره.", capped.tooLarge ? 413 : 400)
  const b = capped.value as Record<string, unknown> | null
  if (!b || typeof b !== "object") return bad("درخواست نامعتبره.")
  if (b.all === true) {
    markAllContactsRead()
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
  }
  if (typeof b.id !== "string" || b.id.length > 40) return bad("درخواست نامعتبره.")
  setContactRead(b.id, b.read !== false)
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
}
