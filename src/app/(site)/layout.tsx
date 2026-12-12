import { headers } from "next/headers"

import { RootShell, rootMetadata, rootViewport } from "@/components/root-shell"

import "../globals.css"

export const metadata = rootMetadata
export const viewport = rootViewport

export default async function SiteLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // per-request render: Next and Base UI need the CSP nonce from proxy.ts
  const nonce = (await headers()).get("x-nonce") ?? undefined
  return <RootShell nonce={nonce}>{children}</RootShell>
}
