import { adminSignedIn } from "@/lib/admin"
import { adminSofrehGuests, getSofreh } from "@/lib/db"
import { bad, rateLimited } from "@/lib/guard"

// Guest names for one sofreh (chain-wide), for the admin sofrehs list.
// Names/kinds/dates only; message text is E2E and never selected.
// Unauthenticated callers get a plain 404, like the other admin routes.
export async function GET(req: Request) {
  if (!(await adminSignedIn())) return new Response(null, { status: 404 })
  if (rateLimited(req, "admin-guests", 120)) return bad("چند دقیقه صبر کن و دوباره امتحان کن.", 429)
  const id = new URL(req.url).searchParams.get("id") ?? ""
  if (!id || id.length > 64 || !getSofreh(id)) return bad("سفره پیدا نشد.", 404)
  const { total, rows } = adminSofrehGuests(id)
  return Response.json({ total, rows }, { headers: { "Cache-Control": "no-store" } })
}
