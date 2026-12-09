import { bad, rateLimited } from "@/lib/guard"
import { ghazal, ghazalIds, isGhazal } from "@/lib/hafez"

export async function GET(req: Request) {
  if (rateLimited(req, "fal", 60)) return bad("چند دقیقه صبر کن و دوباره امتحان کن.", 429)
  try {
    const asked = new URL(req.url).searchParams.get("id")
    if (asked) {
      const id = Number(asked)
      if (!(await isGhazal(id))) return bad("فال پیدا نشد.", 404)
      return Response.json(await ghazal(id))
    }
    const ids = await ghazalIds()
    return Response.json(await ghazal(ids[Math.floor(Math.random() * ids.length)]))
  } catch {
    return bad("الان به دیوان حافظ دسترسی نداریم، کمی بعد دوباره امتحان کن.", 503)
  }
}
