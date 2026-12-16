// The version check must compare the open page with the frontend that
// is deployed now. /api/status is served by the Go backend, whose commit
// stays behind when only the frontend is deployed, and that mismatch
// reloaded the sofreh when a guest came back from payment.
export const dynamic = "force-dynamic"

export function GET() {
  return Response.json(
    { commitSha: process.env.NEXT_PUBLIC_COMMIT_SHA ?? "" },
    { headers: { "Cache-Control": "no-store" } },
  )
}
