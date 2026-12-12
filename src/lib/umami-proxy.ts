// First-party Umami proxy. Replaces the old next.config rewrites, which
// forwarded the visitor's Cookie header (owner/admin/guest sessions) to
// the analytics origin. Here only a small allowlist of headers crosses:
// content-type, user-agent, accept-language, and the client IP (Umami
// hashes it for visitor identity). Cookies and authorization never do.
const UMAMI_URL = (process.env.UMAMI_URL ?? "https://umami.okcomp.ir").replace(/\/$/, "")

// The tracker script is static; cache it in-process so page loads do not
// pay a proxy round-trip to Umami every time.
let scriptCache: { at: number; body: Buffer; contentType: string } | null = null
const SCRIPT_TTL_MS = 60 * 60_000

function forwardHeaders(req: Request): Headers {
  const headers = new Headers()
  for (const name of ["content-type", "user-agent", "accept-language"]) {
    const value = req.headers.get(name)
    if (value) headers.set(name, value)
  }
  const ip = req.headers.get("x-real-ip")?.trim()
  if (ip) headers.set("x-forwarded-for", ip)
  return headers
}

export async function proxyUmamiScript(req: Request): Promise<Response> {
  if (scriptCache && Date.now() - scriptCache.at < SCRIPT_TTL_MS) {
    return new Response(new Uint8Array(scriptCache.body), {
      headers: { "Content-Type": scriptCache.contentType, "Cache-Control": "public, max-age=3600" },
    })
  }
  try {
    const upstream = await fetch(UMAMI_URL + "/script.js", {
      headers: forwardHeaders(req),
      signal: AbortSignal.timeout(5_000),
    })
    if (!upstream.ok) return new Response(null, { status: 502 })
    const body = Buffer.from(await upstream.arrayBuffer())
    const contentType = upstream.headers.get("content-type") ?? "application/javascript"
    scriptCache = { at: Date.now(), body, contentType }
    return new Response(new Uint8Array(body), {
      headers: { "Content-Type": contentType, "Cache-Control": "public, max-age=3600" },
    })
  } catch {
    return new Response(null, { status: 502 })
  }
}

export async function proxyUmamiSend(req: Request): Promise<Response> {
  try {
    const body = await req.arrayBuffer()
    const upstream = await fetch(UMAMI_URL + "/api/send", {
      method: "POST",
      headers: forwardHeaders(req),
      body,
      signal: AbortSignal.timeout(5_000),
    })
    const text = await upstream.text()
    return new Response(text, {
      status: upstream.status,
      headers: { "Content-Type": upstream.headers.get("content-type") ?? "application/json", "Cache-Control": "no-store" },
    })
  } catch {
    return new Response(null, { status: 502 })
  }
}
