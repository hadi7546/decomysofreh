import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { OWNER_COOKIE, readCookie } from "@/lib/cookies"
import { FILE_DIR, getItemFile, hasSession } from "@/lib/db"
import { getS3Object } from "@/lib/s3"

// Attached files are owner-only, like the letters: only the sofreh owner,
// with a valid owner session, may download them.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const item = getItemFile(id)
  if (!item || !item.file_name || !item.file_stored || item.reported) return new Response(null, { status: 404 })
  if (!hasSession(item.sofreh_id, readCookie(req, OWNER_COOKIE))) return new Response(null, { status: 401 })
  if (!/^[a-f0-9]{32}$/.test(item.file_stored)) return new Response(null, { status: 404 })
  const body =
    (await getS3Object("files/" + item.file_stored)) ?? (await readFile(join(/*turbopackIgnore: true*/ FILE_DIR, item.file_stored)).catch(() => null))
  if (!body) return new Response(null, { status: 404 })
  return new Response(body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(item.file_name),
      "Cache-Control": "no-store",
    },
  })
}
