import { RootShell, rootMetadata, rootViewport } from "@/components/root-shell"

import "../globals.css"

export const metadata = rootMetadata
export const viewport = rootViewport

// Prerendered and served from cache: no headers(), no per-request nonce.
// proxy.ts gives "/" the matching cache-compatible CSP.
export default function HomeLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <RootShell>{children}</RootShell>
}
