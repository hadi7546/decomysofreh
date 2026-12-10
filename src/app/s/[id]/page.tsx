import type { Metadata } from "next"
import { cookies } from "next/headers"
import { notFound } from "next/navigation"

import { Guest } from "@/components/guest"
import { GUEST_COOKIE } from "@/lib/cookies"
import { getSofreh, groupIdOf, guestItemInChain, hashToken, publicItems, sofrehPages } from "@/lib/db"

type Props = { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = getSofreh((await params).id)
  if (!s) return {}
  const title = "سفره‌ی یلدای " + s.name
  const description = "یه هدیه روی سفره‌ی یلدای " + s.name + " بذار و براش پیام بنویس."
  const og = { url: "/og.jpg", width: 1200, height: 630, alt: "سفره‌ی یلدای سفره‌مو بچین", type: "image/jpeg" }
  return {
    title,
    description,
    alternates: { canonical: "/s/" + s.id },
    openGraph: { type: "website", url: "/s/" + s.id, siteName: "سفره‌مو بچین", locale: "fa_IR", title, description, images: [og] },
    twitter: { card: "summary_large_image", title, description, images: [og] },
  }
}

export default async function SharePage({ params }: Props) {
  const sofreh = getSofreh((await params).id)
  if (!sofreh) notFound()
  const guest = (await cookies()).get(GUEST_COOKIE)?.value
  const pages = sofrehPages(sofreh.id).map((p) => ({ sofreh: p, items: publicItems(p.id) }))
  const mineId = guest ? guestItemInChain(groupIdOf(sofreh.id) ?? sofreh.id, hashToken(guest)) : null
  return <Guest pages={pages} mineId={mineId} />
}
