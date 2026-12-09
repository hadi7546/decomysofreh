import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { getSofreh, UPLOAD_DIR } from "@/lib/db"

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const image = getSofreh((await params).id)?.image
  if (!image || !/^[a-f0-9]{32}\.webp$/.test(image)) return new Response(null, { status: 404 })
  const body = await readFile(join(/*turbopackIgnore: true*/ UPLOAD_DIR, image)).catch(() => null)
  if (!body) return new Response(null, { status: 404 })
  return new Response(body, { headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=86400" } })
}
