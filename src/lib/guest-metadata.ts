import { createHash } from "node:crypto"
import type { Metadata } from "next"

export function guestMetadata(s: { id: string; name: string }): Metadata {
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
