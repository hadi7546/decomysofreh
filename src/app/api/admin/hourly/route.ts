import { adminSignedIn } from "@/lib/admin"
import { hourlyActivity, type HourlyScope } from "@/lib/db"
import { bad } from "@/lib/guard"

// Hourly activity for one scope. Unauthenticated callers get a plain 404,
// like the other admin routes, so the admin path stays hidden.
const SCOPES = new Set(["today", "yesterday", "week", "all"])

export async function GET(req: Request) {
  if (!(await adminSignedIn())) return new Response(null, { status: 404 })
  const u = new URL(req.url)
  const scope = (u.searchParams.get("scope") ?? "today") as HourlyScope
  if (!SCOPES.has(scope)) return bad("بازه نامعتبره.")
  return Response.json(hourlyActivity(scope), { headers: { "Cache-Control": "no-store" } })
}
