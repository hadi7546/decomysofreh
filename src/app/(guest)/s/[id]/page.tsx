import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { Guest } from "@/components/guest"
import { getGuestPage } from "@/lib/backend"

type Props = { params: Promise<{ id: string }> }

// ISR: one render per sofreh per 10s at most, shared by every guest.
// The HTML holds nothing per-visitor; the guest's own item comes from
// GET /api/sofreh/{id}/mine in the browser, and the board polling
// refreshes items (and hidden names) while placing. A few seconds of
// staleness is invisible next to that.
export const revalidate = 10

// No sofreh is known at build time; an empty list plus dynamicParams
// (the default) makes each page render on first visit and then serve
// from the ISR cache until revalidation.
export function generateStaticParams() {
  return []
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await getGuestPage((await params).id)
  if (!data) return {}
  const s = data.sofreh
  const title = "سفره‌ی یلدای " + s.name
  const description = "سفره‌ی یلدای " + s.name + " رو بچین و براش پیام بنویس."
  // og:image is rendered by the Go backend (nginx routes it there in
  // production, the next.config rewrite does locally); name it explicitly
  // now that there is no opengraph-image route next to this page.
  const image = { url: "/s/" + s.id + "/opengraph-image", width: 1200, height: 630, alt: "سفره‌ی یلدا", type: "image/png" }
  return {
    title,
    description,
    alternates: { canonical: "/s/" + s.id },
    openGraph: { type: "website", url: "/s/" + s.id, siteName: "سفره‌مو بچین", locale: "fa_IR", title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  }
}

export default async function SharePage({ params }: Props) {
  const data = await getGuestPage((await params).id)
  if (!data) notFound()
  return <Guest pages={data.pages} allowFile={data.allowFile} allowAudio={data.allowAudio} themeVars={data.themeVars ?? undefined} />
}
