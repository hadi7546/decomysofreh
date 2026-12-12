import { adminSignedIn } from "@/lib/admin"
import { readJsonCapped } from "@/lib/body"
import { setContactReply } from "@/lib/db"
import { bad, cleanText, rateLimited } from "@/lib/guard"

export async function POST(req: Request) {
  if (!(await adminSignedIn())) return new Response(null, { status: 404 })
  if (rateLimited(req, "admin-contact-reply", 120)) return bad("زیادی درخواست فرستادی. کمی بعد دوباره امتحان کن.", 429)
  const capped = await readJsonCapped(req, 16_000)
  if (!capped.ok) return bad(capped.tooLarge ? "جواب خیلی بلنده." : "درخواست نامعتبره.", capped.tooLarge ? 413 : 400)
  const b = capped.value as Record<string, unknown> | null
  if (!b || typeof b !== "object") return bad("درخواست نامعتبره.")
  if (typeof b.id !== "string" || b.id.length > 40 || typeof b.reply !== "string") return bad("درخواست نامعتبره.")
  const reply = b.reply.trim() ? cleanText(b.reply, 2000, true) : null
  if (b.reply.trim() && !reply) return bad("جواب حداکثر ۲۰۰۰ حرفه.")
  if (!setContactReply(b.id, reply)) return new Response(null, { status: 404 })
  return Response.json({ ok: true, reply }, { headers: { "Cache-Control": "no-store" } })
}
