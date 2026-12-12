import { adminSignedIn } from "@/lib/admin"
import { umamiStats, type UmamiRange } from "@/lib/umami"

// Umami traffic stats for the admin summary. Fetched client-side after the
// page renders so a slow/down Umami never slows the dashboard; the lib
// caches for 60s and returns null on any failure. Unauthenticated callers
// get a plain 404, like the other admin routes.
export async function GET(req: Request) {
  if (!(await adminSignedIn())) return new Response(null, { status: 404 })
  const range = new URL(req.url).searchParams.get("range")
  const valid: UmamiRange[] = ["today", "7", "14", "30"]
  const data = await umamiStats(valid.includes(range as UmamiRange) ? (range as UmamiRange) : "today")
  return Response.json({ data }, { headers: { "Cache-Control": "no-store" } })
}
