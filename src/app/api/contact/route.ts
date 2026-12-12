import { contactId } from "@/lib/cookies"
import { addContact, hashToken } from "@/lib/db"
import { bad, cleanText, rateLimited } from "@/lib/guard"
import { readJsonCapped } from "@/lib/body"

export async function POST(req: Request) {
  if (rateLimited(req, "contact", 5, 60 * 60_000)) return bad("چند بار پیام فرستادی. یه ساعت دیگه دوباره امتحان کن.", 429)
  const capped = await readJsonCapped(req)
  if (!capped.ok) return bad(capped.tooLarge ? "پیام خیلی بلنده." : "درخواست نامعتبره.", capped.tooLarge ? 413 : 400)
  const b = capped.value as Record<string, unknown> | null
  if (!b || typeof b !== "object") return bad("درخواست نامعتبره.")
  // honeypot: bots fill every field, people never see this one
  if (b.website) return Response.json({ ok: true })
  const contact = b.contact ? cleanText(b.contact, 100) : ""
  if (contact === null) return bad("نام یا راه ارتباطی حداکثر ۱۰۰ حرفه.")
  const message = cleanText(b.message, 1000, true)
  if (!message) return bad("پیامت رو بنویس، حداکثر ۱۰۰۰ حرف.")
  const sender = contactId(req)
  addContact(contact, message, hashToken(sender.id))
  const headers = new Headers({ "Cache-Control": "no-store" })
  if (sender.setCookie) headers.set("Set-Cookie", sender.setCookie)
  return Response.json({ ok: true }, { headers })
}
