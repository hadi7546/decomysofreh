import { guestMetadata } from "@/lib/guest-metadata"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { Guest } from "@/components/guest-shell"
import { getGuestMeta } from "@/lib/backend"

type Props = { params: Promise<{ id: string }> }

// Fallback for missing boards, unusual IDs, and requests without the proxy.
export const dynamic = "force-dynamic"

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = await getGuestMeta((await params).id)
  // No notFound() here: thrown from generateMetadata it streams past
  // the not-found boundary and Next shows its default error page.
  // The page component below decides the 404 instead.
  if (!s) return { title: "این سفره پیدا نشد", robots: { index: false, follow: false } }
  return guestMetadata(s)
}

export default async function SharePage({ params }: Props) {
  const { id } = await params
  // Cached per request, so this is the same lookup generateMetadata
  // already did. Deciding here, before any shell streams, keeps the
  // status a real 404 with our Persian not-found page.
  const meta = await getGuestMeta(id)
  if (!meta) notFound()
  return <Guest id={id} initialLanguage={meta.language === "en" ? "en" : "fa"} />
}
