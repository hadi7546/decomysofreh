import { SofrehNotFound } from "@/components/sofreh-not-found"

export default function NotFound() {
  return <SofrehNotFound />
}

// Rendered per request so the CSP nonce in proxy.ts matches its scripts;
// a prerendered 404 would carry no nonce and hydration would be blocked.
export const dynamic = "force-dynamic"
