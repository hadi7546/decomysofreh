import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { Owner } from "@/components/owner"
import { getOwnerPage } from "@/lib/backend"

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  return {
    title: "سفره‌ی من",
    robots: { index: false, follow: false },
    // installing from here puts this sofreh on the home screen; the
    // manifest itself is served by the Go backend
    manifest: "/s/" + id + "/manifest.webmanifest",
  }
}

export default async function OwnerPage({ params }: { params: Promise<{ id: string }> }) {
  const data = await getOwnerPage((await params).id)
  if (!data) notFound()
  return <Owner id={data.id} name={data.name} themeVars={data.themeVars ?? undefined} deletedAt={data.deletedAt} restoreUntil={data.restoreUntil} />
}
