import { adminSignedIn } from "@/lib/admin"
import { fileUploadEnabled, setSetting } from "@/lib/db"
import { bad } from "@/lib/guard"
import { readJsonCapped } from "@/lib/body"

// Admin toggle for guest file attach (on Hadi's sofreh). Unauthenticated callers
// get a plain 404, like the other admin routes, so the admin path stays hidden.
export async function POST(req: Request) {
  if (!(await adminSignedIn())) return new Response(null, { status: 404 })
  const capped = await readJsonCapped(req)
  if (!capped.ok) return bad(capped.tooLarge ? "پیام خیلی بلنده." : "درخواست نامعتبره.", capped.tooLarge ? 413 : 400)
  const b = capped.value as Record<string, unknown> | null
  if (!b || typeof b !== "object" || typeof b.enabled !== "boolean") return bad("درخواست نامعتبره.")
  setSetting("file_upload_enabled", b.enabled ? "1" : "0")
  return Response.json({ ok: true, enabled: fileUploadEnabled() }, { headers: { "Cache-Control": "no-store" } })
}
