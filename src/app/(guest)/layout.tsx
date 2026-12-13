import { RootShell, rootMetadata, rootViewport } from "@/components/root-shell"

import "../globals.css"

export const metadata = rootMetadata
export const viewport = rootViewport

// Guest sofreh pages are ISR-cached and shared by every visitor, so like
// the home page they render with no per-request nonce; proxy.ts gives
// /s/<id> the matching cache-compatible CSP. The owner page stays in
// (site) with the nonce policy.
export default function GuestLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <RootShell>{children}</RootShell>
}
