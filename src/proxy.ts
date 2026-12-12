import { NextRequest, NextResponse } from "next/server"

export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID())
  const dev = process.env.NODE_ENV === "development"
  // The Yektanet native ad runs on the home page only; every other page
  // (sofreh, owner, admin) keeps the tight policy below untouched.
  const ads = request.nextUrl.pathname === "/"
  const csp = [
    "default-src 'self'",
    // strict-dynamic already lets the nonce'd bundle load yn_pub.js and its
    // chunks; the hosts are for browsers without strict-dynamic support
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}${ads ? " https://cdn.yektanet.ir https://*.yektanet.com" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    // React and Base UI set positions through style attributes
    "style-src-attr 'unsafe-inline'",
    // ad creatives come from arbitrary advertiser CDNs
    ads ? "img-src 'self' data: blob: https:" : "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self'",
    // ad requests and impression/click beacons
    ads ? "connect-src 'self' https://*.yektanet.ir https://*.yektanet.com" : "connect-src 'self'",
    // yn_pub renders through an iframe served from cdn.yektanet.com
    ads ? "frame-src https://cdn.yektanet.com" : "",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    request.nextUrl.protocol === "https:" ? "upgrade-insecure-requests" : "",
  ]
    .filter(Boolean)
    .join("; ")
  const headers = new Headers(request.headers)
  headers.set("x-nonce", nonce)
  headers.set("Content-Security-Policy", csp)
  const res = NextResponse.next({ request: { headers } })
  res.headers.set("Content-Security-Policy", csp)
  return res
}

export const config = {
  matcher: [{ source: "/((?!api|_next/static|_next/image|favicon.ico|og.jpg).*)" }],
}
