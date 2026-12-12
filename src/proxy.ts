import { NextRequest, NextResponse } from "next/server"

export function proxy(request: NextRequest) {
  const dev = process.env.NODE_ENV === "development"
  const home = request.nextUrl.pathname === "/"
  // The home page is a prerendered, cached shell (see app/(home)), so it
  // cannot carry a per-request nonce: Next's inline RSC scripts and Base
  // UI's style elements need 'unsafe-inline' there. That is the tradeoff
  // for serving 75% of traffic from cache; the home page holds no session
  // or user data. 'strict-dynamic' must go too, as it would make browsers
  // ignore 'unsafe-inline'. Every other page keeps the nonce policy below.
  // The Yektanet native ad also runs on the home page only.
  const nonce = home ? null : btoa(crypto.randomUUID())
  const csp = [
    "default-src 'self'",
    home
      ? `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""} https://cdn.yektanet.ir https://*.yektanet.com`
      : // strict-dynamic lets the nonce'd bundle load its chunks; the hosts
        // in the home branch above are for the ad script and its chunks
        `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    home ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    // React and Base UI set positions through style attributes
    "style-src-attr 'unsafe-inline'",
    // ad creatives come from arbitrary advertiser CDNs
    home ? "img-src 'self' data: blob: https:" : "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self'",
    // ad requests and impression/click beacons
    home ? "connect-src 'self' https://*.yektanet.ir https://*.yektanet.com" : "connect-src 'self'",
    // yn_pub renders through an iframe served from cdn.yektanet.com
    home ? "frame-src https://cdn.yektanet.com" : "",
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
  headers.set("Content-Security-Policy", csp)
  const res = NextResponse.next({ request: { headers } })
  res.headers.set("Content-Security-Policy", csp)
  return res
}

export const config = {
  matcher: [{ source: "/((?!api|_next/static|_next/image|favicon.ico|og.jpg).*)" }],
}
