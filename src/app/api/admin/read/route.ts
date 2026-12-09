import { adminSignedIn } from "@/lib/admin"
import { setContactRead } from "@/lib/db"
import { bad } from "@/lib/guard"

export async function POST(req: Request) {
  if (!(await adminSignedIn())) return new Response(null, { status: 404 })
  const b = await req.json().catch(() => null)
  if (!b || typeof b.id !== "string" || b.id.length > 40) return bad("درخواست نامعتبره.")
  setContactRead(b.id, b.read !== false)
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
}
