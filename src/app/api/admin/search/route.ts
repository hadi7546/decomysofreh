import { adminSignedIn } from "@/lib/admin"
import { searchSofrehs, type SofrehFilter } from "@/lib/db"
import { bad, rateLimited } from "@/lib/guard"

// Server-side admin search across ALL logical sofrehs (name match + filter),
// with pagination. Unauthenticated callers get a plain 404, like the other
// admin routes, so the admin path stays hidden.
const FILTERS = new Set(["all", "empty", "full", "multi", "files", "voice", "upload"])

export async function GET(req: Request) {
  if (!(await adminSignedIn())) return new Response(null, { status: 404 })
  if (rateLimited(req, "admin-search", 120)) return bad("چند دقیقه صبر کن و دوباره امتحان کن.", 429)
  const u = new URL(req.url)
  const q = (u.searchParams.get("q") ?? "").slice(0, 100)
  const filter = (u.searchParams.get("filter") ?? "all") as SofrehFilter
  const limit = Math.min(100, Math.max(1, Number(u.searchParams.get("limit") ?? 30) || 30))
  const offset = Math.max(0, Number(u.searchParams.get("offset") ?? 0) || 0)
  if (!FILTERS.has(filter)) return bad("فیلتر نامعتبره.")
  const { total, rows } = searchSofrehs(q, filter, limit, offset)
  return Response.json({ total, rows }, { headers: { "Cache-Control": "no-store" } })
}
