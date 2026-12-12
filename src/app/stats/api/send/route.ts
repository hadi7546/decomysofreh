import { proxyUmamiSend } from "@/lib/umami-proxy"

// Umami collect endpoint, first-party. Proxied by a route handler (not a
// rewrite) so the visitor's cookies are never forwarded to Umami.
export const runtime = "nodejs"

export async function POST(req: Request) {
  return proxyUmamiSend(req)
}
