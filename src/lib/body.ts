// Capped request-body reading: the byte cap is enforced while streaming,
// before any parsing happens, so a lying or absent Content-Length header
// can never make the server buffer an unbounded body.
export type Capped<T> = { ok: true; value: T } | { ok: false; tooLarge: boolean }

export async function readCapped(req: Request, maxBytes: number): Promise<Buffer | null> {
  const body = req.body
  if (!body) return Buffer.alloc(0)
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        // stop reading; the framework discards the rest of the body
        // once the 413 response is sent
        return null
      }
      chunks.push(value)
    }
  } catch {
    return null
  }
  return Buffer.concat(chunks)
}

export async function readJsonCapped(req: Request, maxBytes = 8000): Promise<Capped<unknown>> {
  const bytes = await readCapped(req, maxBytes)
  if (bytes === null) return { ok: false, tooLarge: true }
  try {
    return { ok: true, value: JSON.parse(bytes.toString("utf8")) }
  } catch {
    return { ok: false, tooLarge: false }
  }
}

export async function readFormCapped(req: Request, maxBytes: number): Promise<Capped<FormData>> {
  const bytes = await readCapped(req, maxBytes)
  if (bytes === null) return { ok: false, tooLarge: true }
  try {
    const res = new Response(bytes as unknown as BodyInit, { headers: { "content-type": req.headers.get("content-type") ?? "multipart/form-data" } })
    return { ok: true, value: await res.formData() }
  } catch {
    return { ok: false, tooLarge: false }
  }
}
