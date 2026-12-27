import { cookies, headers } from "next/headers"

import { RootShell, rootMetadata, rootViewport } from "@/components/root-shell"

import "../globals.css"

export const metadata = rootMetadata
export const viewport = rootViewport

// Public first segments under (site); anything else is the admin slug
// candidate. The admin theme lives in a cookie, but the shell div that
// carries it renders only after the session check, so until then the
// document canvas is the public near-black background and a refresh in
// light mode flashes black. Painting html/body with the admin shell
// color up front (from the cookie, before first paint) removes that.
const PUBLIC_SEGMENTS = new Set(["public", "check", "about", "brand", "faq", "privacy", "find", "s", "gift", "message", "group-gift", "contact", "login"])

export default async function SiteLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // per-request render: Next and Base UI need the CSP nonce from proxy.ts
  const h = await headers()
  const nonce = h.get("x-nonce") ?? undefined
  const segment = (h.get("x-pathname") ?? "").split("/")[1] ?? ""
  let canvas: { background: string; colorScheme: "light" | "dark" } | undefined
  if (segment && !PUBLIC_SEGMENTS.has(segment)) {
    const light = (await cookies()).get("admin-theme")?.value === "light"
    canvas = light
      ? { background: "#f5f6fa", colorScheme: "light" }
      : { background: "#101010", colorScheme: "dark" }
  }
  return (
    <RootShell nonce={nonce} canvas={canvas}>
      {children}
    </RootShell>
  )
}
