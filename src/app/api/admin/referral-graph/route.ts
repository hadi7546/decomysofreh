import { adminSignedIn } from "@/lib/admin"
import { referralGraph } from "@/lib/db"

// All referral edges for the admin graph. Names/dates/gift counts only;
// message text is E2E and never selected. Unauthenticated callers get a
// plain 404, like the other admin routes.
export async function GET() {
  if (!(await adminSignedIn())) return new Response(null, { status: 404 })
  return Response.json({ nodes: referralGraph() }, { headers: { "Cache-Control": "no-store" } })
}
