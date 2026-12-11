import { adminSignedIn } from "@/lib/admin"
import { hourItems, type HourlyScope } from "@/lib/db"
import { bad, rateLimited } from "@/lib/guard"

// Items placed in one hour of the day, within a scope, newest first.
// Unauthenticated callers get a plain 404, like the other admin routes,
// so the admin path stays hidden.
const SCOPES = new Set(["today", "yesterday", "week", "all"])

export async function GET(req: Request) {
  if (!(await adminSignedIn())) return new Response(null, { status: 404 })
  if (rateLimited(req, "admin-hour", 120)) return bad("چند دقیقه صبر کن و دوباره امتحان کن.", 429)
  const u = new URL(req.url)
  const scope = (u.searchParams.get("scope") ?? "today") as HourlyScope
  const hour = Number(u.searchParams.get("hour"))
  const limit = Math.min(100, Math.max(1, Number(u.searchParams.get("limit") ?? 20) || 20))
  const offset = Math.max(0, Number(u.searchParams.get("offset") ?? 0) || 0)
  if (!SCOPES.has(scope)) return bad("بازه نامعتبره.")
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return bad("ساعت نامعتبره.")
  const { total, rows } = hourItems(scope, hour, limit, offset)
  return Response.json({ total, rows }, { headers: { "Cache-Control": "no-store" } })
}
