import type { Metadata } from "next"
import { cookies } from "next/headers"
import { notFound } from "next/navigation"

import { Guest } from "@/components/guest"
import { FILE_UPLOAD_GROUPS } from "@/lib/config"
import { GUEST_COOKIE } from "@/lib/cookies"
import { audioEnabled, carpetThemeEnabled, getSofreh, fileUploadEnabled, groupIdOf, guestItemPlacedAt, hashToken, publicItems, sofrehPages } from "@/lib/db"
import { sofrehThemeStyle } from "@/lib/theme"
import { guestPagesCacheGet, guestPagesCacheSet } from "@/lib/board-cache"
import type { PublicItem, Sofreh } from "@/lib/catalog"

type Props = { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = getSofreh((await params).id)
  if (!s) return {}
  const title = "سفره‌ی یلدای " + s.name
  const description = "سفره‌ی یلدای " + s.name + " رو بچین و براش پیام بنویس."
  // og:image comes from the opengraph-image route next to this page
  return {
    title,
    description,
    alternates: { canonical: "/s/" + s.id },
    openGraph: { type: "website", url: "/s/" + s.id, siteName: "سفره‌مو بچین", locale: "fa_IR", title, description },
    twitter: { card: "summary_large_image", title, description },
  }
}

export default async function SharePage({ params }: Props) {
  const sofreh = getSofreh((await params).id)
  if (!sofreh) notFound()
  const guest = (await cookies()).get(GUEST_COOKIE)?.value
  // pages+items are the same for every guest and bust on place/move/
  // hide-names (board-cache), so a 5s memo removes the per-request queries
  // without anyone seeing a stale board after a gift lands
  type GuestPages = { sofreh: Sofreh; items: PublicItem[] }[]
  let pages = guestPagesCacheGet<GuestPages>(sofreh.id)
  if (!pages) {
    pages = sofrehPages(sofreh.id).map((p) => ({ sofreh: p, items: publicItems(p.id, p.hideNames) }))
    guestPagesCacheSet(sofreh.id, pages, pages.map((p) => p.sofreh.id))
  }
  const mine = guest ? guestItemPlacedAt(groupIdOf(sofreh.id) ?? sofreh.id, hashToken(guest)) : null
  // file attach is only offered on Hadi's sofreh, and only while the admin toggle is on; the guest page never learns whether a file exists
  const allowFile = FILE_UPLOAD_GROUPS.has(groupIdOf(sofreh.id) ?? sofreh.id) && fileUploadEnabled()
  // voice notes are offered on E2E sofrehs, and only while the admin toggle is on
  const allowAudio = audioEnabled()
  return <Guest pages={pages} mineId={mine?.id ?? null} minePlacedAt={mine?.created_at ?? null} allowFile={allowFile} allowAudio={allowAudio} themeVars={carpetThemeEnabled() ? await sofrehThemeStyle(sofreh) : undefined} />
}
