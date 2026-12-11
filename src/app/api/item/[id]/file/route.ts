import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { OWNER_COOKIE, readCookie } from "@/lib/cookies"
import { FILE_DIR, getItemFile, hasSession } from "@/lib/db"
import { bad, rateLimited } from "@/lib/guard"
import { getS3Object } from "@/lib/s3"

// Attached files are owner-only, like the letters: only the sofreh owner,
// with a valid owner session, may download them.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const item = getItemFile(id)
  if (!item) return new Response(null, { status: 404 })
  // the session is checked before the missing/reported check, so an
  // unauthenticated caller always gets the same 401 for an existing item
  if (!hasSession(item.sofreh_id, readCookie(req, OWNER_COOKIE))) return new Response(null, { status: 401 })
  if (rateLimited(req, "item-dl", 60)) return bad("چند دقیقه صبر کن و دوباره امتحان کن.", 429)
  if (!item.file_name || !item.file_stored || item.reported) return new Response(null, { status: 404 })
  if (!/^[a-f0-9]{32}$/.test(item.file_stored)) return new Response(null, { status: 404 })
  const body =
    (await getS3Object("files/" + item.file_stored)) ?? (await readFile(join(/*turbopackIgnore: true*/ FILE_DIR, item.file_stored)).catch(() => null))
  if (!body) return new Response(null, { status: 404 })
  return new Response(body, {
    headers: {
      "Content-Type": "application/octet-stream",
      // encodeURIComponent leaves ' unescaped, so percent-encode it too;
      // a raw ' or % in the header value could break out of the filename
      "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(item.file_name).replace(/'/g, "%27"),
      "Cache-Control": "no-store",
    },
  })
}
