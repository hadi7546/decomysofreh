import { proxyUmamiScript } from "@/lib/umami-proxy"

// Umami tracker, first-party. Proxied by a route handler (not a rewrite)
// so the visitor's cookies are never forwarded to the analytics origin.
export const runtime = "nodejs"

export async function GET(req: Request) {
  return proxyUmamiScript(req)
}
