import { createHash } from "node:crypto"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { Guest } from "@/components/guest-shell"
import { getGuestMeta } from "@/lib/backend"

type Props = { params: Promise<{ id: string }> }

// Static shell: the HTML is the same skeleton for every sofreh and the
// browser loads the board from the Go API (/items + /mine), so Next
// never renders a board. Profiling showed the old per-sofreh ISR-miss
// render cost ~31ms CPU and about a third of Next's CPU in the
// production mix. Only the title/OG tags are per-sofreh; they need
// just the name. The owner can rename the sofreh and the preview must
// follow immediately, so this shell is dynamic: title/OG tags are
// rendered fresh on every request instead of ISR-cached for an hour.
export const dynamic = "force-dynamic"

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = await getGuestMeta((await params).id)
  if (!s) notFound()
  const title = "سفره‌ی یلدای " + s.name
  const description = "سفره‌ی یلدای " + s.name + " رو بچین و براش پیام بنویس."
  // og:image is rendered by the Go backend (nginx routes it there in
  // production, the next.config rewrite does locally); name it explicitly
  // now that there is no opengraph-image route next to this page.
  const image = { url: "/s/" + s.id + "/opengraph-image?v=" + createHash("sha256").update(s.name).digest("hex").slice(0, 12), width: 1200, height: 630, alt: "سفره‌ی یلدا", type: "image/png" }
  return {
    title,
    description,
    alternates: { canonical: "/s/" + s.id },
    openGraph: { type: "website", url: "/s/" + s.id, siteName: "سفره‌مو بچین", locale: "fa_IR", title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  }
}

export default async function SharePage({ params }: Props) {
  return <Guest id={(await params).id} />
}
