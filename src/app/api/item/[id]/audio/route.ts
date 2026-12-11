import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { UNLOCK_AT } from "@/lib/config"
import { OWNER_COOKIE, readCookie } from "@/lib/cookies"
import { AUDIO_DIR, getItemAudio, hasSession } from "@/lib/db"
import { bad, rateLimited } from "@/lib/guard"
import { getS3Object } from "@/lib/s3"

// Sealed voice notes are owner-only, like the letters: only the sofreh owner,
// with a valid owner session, may download them, and only after the Yalda unlock.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const item = getItemAudio(id)
  if (!item) return new Response(null, { status: 404 })
  // the session is checked before the missing/reported check, so an
  // unauthenticated caller always gets the same 401 for an existing item
  if (!hasSession(item.sofreh_id, readCookie(req, OWNER_COOKIE))) return new Response(null, { status: 401 })
  if (rateLimited(req, "item-dl", 60)) return bad("چند دقیقه صبر کن و دوباره امتحان کن.", 429)
  if (!item.audio_stored || !item.audio_enc || item.reported) return new Response(null, { status: 404 })
  if (Date.now() < UNLOCK_AT) return new Response(null, { status: 404 })
  if (!/^[a-f0-9]{32}$/.test(item.audio_stored)) return new Response(null, { status: 404 })
  const body =
    (await getS3Object("audio/" + item.audio_stored)) ?? (await readFile(join(/*turbopackIgnore: true*/ AUDIO_DIR, item.audio_stored)).catch(() => null))
  if (!body) return new Response(null, { status: 404 })
  return new Response(body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "no-store",
    },
  })
}
