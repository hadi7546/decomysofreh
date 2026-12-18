import { createHash } from "node:crypto"
import type { Metadata } from "next"

import type { SofrehLanguage } from "@/lib/catalog"

export function guestMetadata(s: { id: string; name: string; language?: SofrehLanguage }): Metadata {
  const en = s.language === "en"
  const title = en ? s.name + "'s Yalda sofreh" : "سفره‌ی یلدای " + s.name
  const description = en
    ? "Set " + s.name + "'s Yalda sofreh and write them a message. It opens on Yalda night."
    : "سفره‌ی یلدای " + s.name + " رو بچین و براش پیام بنویس."
  // og:image is rendered by the Go backend (nginx routes it there in
  // production, the next.config rewrite does locally); name it explicitly
  // now that there is no opengraph-image route next to this page. The
  // version hash covers the language too, so switching it busts the
  // cached preview card.
  const image = { url: "/s/" + s.id + "/opengraph-image?v=" + createHash("sha256").update(s.name + "|" + (s.language ?? "fa")).digest("hex").slice(0, 12), width: 1200, height: 630, alt: en ? "Yalda sofreh" : "سفره‌ی یلدا", type: "image/png" }
  return {
    title,
    description,
    alternates: { canonical: "/s/" + s.id },
    openGraph: { type: "website", url: "/s/" + s.id, siteName: en ? "DecoMySofreh" : "سفره‌مو بچین", locale: en ? "en_US" : "fa_IR", title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  }
}
