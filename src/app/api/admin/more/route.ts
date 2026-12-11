import { adminSignedIn } from "@/lib/admin"
import { listContacts, recentItems, reportedItems } from "@/lib/db"
import { bad, rateLimited } from "@/lib/guard"

// "Show more" for the admin lists (recent items, contacts, reported items).
// Unauthenticated callers get a plain 404, like the other admin routes.
export async function GET(req: Request) {
  if (!(await adminSignedIn())) return new Response(null, { status: 404 })
  if (rateLimited(req, "admin-more", 120)) return bad("چند دقیقه صبر کن و دوباره امتحان کن.", 429)
  const u = new URL(req.url)
  const kind = u.searchParams.get("kind")
  const limit = Math.min(100, Math.max(1, Number(u.searchParams.get("limit") ?? 30) || 30))
  const offset = Math.max(0, Number(u.searchParams.get("offset") ?? 0) || 0)
  if (kind === "items") return Response.json({ rows: recentItems(limit, offset) }, { headers: { "Cache-Control": "no-store" } })
  if (kind === "contacts") return Response.json({ rows: listContacts(limit, offset) }, { headers: { "Cache-Control": "no-store" } })
  if (kind === "reported") return Response.json({ rows: reportedItems(limit, offset) }, { headers: { "Cache-Control": "no-store" } })
  return bad("درخواست نامعتبره.")
}
