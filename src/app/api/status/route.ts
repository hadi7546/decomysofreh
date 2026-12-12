import { sofrehCapReachedCached } from "@/lib/db"

// Tiny public status for the cached home page: is the sofreh cap reached?
// The count behind it is cached 30s in db.ts, so this stays cheap.
export function GET() {
  return Response.json(
    { full: sofrehCapReachedCached() },
    { headers: { "Cache-Control": "public, max-age=5, stale-while-revalidate=25" } },
  )
}
