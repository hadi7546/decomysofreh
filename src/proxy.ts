import { NextRequest, NextResponse } from "next/server"

export async function proxy(request: NextRequest) {
  const dev = process.env.NODE_ENV === "development"
  const path = request.nextUrl.pathname
  // The home page and the guest sofreh page are cached shells (see
  // app/(home) and app/(guest)), so they cannot carry a per-request
  // nonce: Next's inline RSC scripts and Base UI's style elements need
  // 'unsafe-inline' there. That is the tradeoff for serving most traffic
  // from cache. Be honest about the guest page: it holds no session, but
  // the guest types their letter there, so plaintext sits in the DOM
  // before it is encrypted, which makes this page more sensitive than
  // the home page. The risk is accepted because nothing on that page
  // injects raw HTML (no dangerouslySetInnerHTML or innerHTML; names
  // are React-escaped) and connect-src and form-action stay 'self', so
  // an injected script would have no easy way out. Adding any raw-HTML
  // injection to the guest page breaks that assumption: revisit this
  // policy first. 'strict-dynamic' must go too, as it would make
  // browsers ignore 'unsafe-inline'. The owner page (/s/<id>/owner)
  // and every other page keep the nonce policy.
  // @username share link: resolve through the backend (only while the
  // owner keeps username sharing on) and rewrite to the guest page,
  // keeping the pretty @username in the address bar. Unknown or
  // switched-off usernames fall through to the plain 404.
  const at = /^\/@([A-Za-z0-9][A-Za-z0-9_.-]{2,29})$/.exec(path)
  let rewriteTo: string | null = null
  const backend = (process.env.BACKEND_URL ?? "http://127.0.0.1:3748").replace(/\/+$/, "")
  // nginx overwrites x-real-ip before the request reaches Next, and the
  // Go backend rate-limits username resolution by it. Forward it, or
  // every visitor shares the backend's single "local" bucket and
  // @username links start 404ing once that bucket fills. The timeout
  // keeps a hung backend from piling up proxy requests.
  const realIp = request.headers.get("x-real-ip")
  const backendInit: RequestInit = {
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
    ...(realIp ? { headers: { "x-real-ip": realIp } } : {}),
  }
  let resolved: { id: string; name: string } | undefined
  if (at) {
    const res = await fetch(backend + "/api/username/resolve?username=" + encodeURIComponent(at[1].toLowerCase()), backendInit).catch(() => null)
    const data = await res?.json().catch(() => null)
    if (res?.ok && typeof data?.id === "string") {
      rewriteTo = "/s/" + data.id
      if (typeof data.name === "string") resolved = data
    }
  }
  // The internal route is only reachable by rewrite. Always check existence
  // and name first so a cached page cannot outlive a deletion or rename.
  if (/^\/s\/[^/]+\/render\//.test(path)) return new NextResponse(null, { status: 404 })
  const guest = /^\/s\/([A-Za-z0-9_-]+)$/.exec(rewriteTo ?? path)
  // Next normalizes loopback IPs to localhost. With an explicit loopback
  // bind it can send a rewrite through the proxy a second time, so use
  // the existing dynamic page in that configuration.
  const host = process.env.HOSTNAME
  const loopback = host === "127.0.0.1" || host === "::1" || host === "localhost"
  if (guest && !loopback && (request.method === "GET" || request.method === "HEAD")) {
    const id = guest[1]
    // A backend failure falls through to the dynamic page, which makes
    // the same call and reports it as before, instead of the proxy 500ing.
    const meta = resolved ? null : await fetch(backend + "/api/sofreh/" + id + "/meta", backendInit).catch(() => null)
    const data = resolved ?? (meta?.ok ? await meta.json().catch(() => null) : null)
    if (data?.id === id && typeof data.name === "string") {
      rewriteTo = "/s/" + id + "/render/n" + Buffer.from(data.name).toString("base64url")
    }
  }
  const cached = path === "/" || /^\/s\/[^/]+$/.test(path) || rewriteTo !== null
  const nonce = cached ? null : btoa(crypto.randomUUID())
  const csp = [
    "default-src 'self'",
    cached
      ? `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`
      : // strict-dynamic lets the nonce'd bundle load its chunks
        `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    cached ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    // React and Base UI set positions through style attributes
    "style-src-attr 'unsafe-inline'",
    // Images (photos, carpets, gift art) come from the CDN host; see
    // CDN_BASE in src/lib/catalog.ts. Everything else stays 'self'.
    "img-src 'self' data: blob: https://cdn.decomysofreh.ir",
    "media-src 'self' blob:",
    "font-src 'self'",
    "connect-src 'self'",
    // The Daramet donation goal bar is the only external frame allowed.
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    request.nextUrl.protocol === "https:" ? "upgrade-insecure-requests" : "",
  ]
    .filter(Boolean)
    .join("; ")
  const headers = new Headers(request.headers)
  if (nonce) headers.set("x-nonce", nonce)
  headers.set("x-pathname", path)
  headers.set("Content-Security-Policy", csp)
  const res = rewriteTo
    ? NextResponse.rewrite(new URL(rewriteTo + request.nextUrl.search, request.url), { request: { headers } })
    : NextResponse.next({ request: { headers } })
  res.headers.set("Content-Security-Policy", csp)
  if (guest) res.headers.set("Cache-Control", "private, no-store")
  if (path === "/story" || path === "/1405/yalda") {
    res.headers.set("Cache-Control", "private, no-store")
    res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive")
    res.headers.set("Referrer-Policy", "no-referrer")
  }
  if (path === "/") {
    // The home shell is ISR (revalidate=30), which Next labels
    // s-maxage=30 with a year of stale-while-revalidate and no browser
    // max-age at all, so a phone can keep serving the shell (and the
    // bundle it points at) from its own cache long after a deploy.
    // Browsers must revalidate on every visit; the ETag keeps that a
    // cheap 304, and shared caches keep the 30s window.
    res.headers.set("Cache-Control", "public, max-age=0, must-revalidate, s-maxage=30, stale-while-revalidate=60")
  }
  return res
}

export const config = {
  matcher: [{ source: "/((?!api|_next/static|_next/image|frontend-version$|favicon[.]ico$|og[.]jpg$|icon[.]svg$|apple-touch-icon[.]png$|icons/|sw[.]js$|robots[.]txt$|sitemap[.]xml$).*)" }],
}
