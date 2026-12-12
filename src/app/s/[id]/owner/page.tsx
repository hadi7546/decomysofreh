import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { Owner } from "@/components/owner"
import { carpetThemeEnabled, getSofreh } from "@/lib/db"
import { sofrehThemeStyle } from "@/lib/theme"

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  return {
    title: "سفره‌ی من",
    robots: { index: false, follow: false },
    // installing from here puts this sofreh on the home screen
    manifest: "/s/" + id + "/manifest.webmanifest",
  }
}

export default async function OwnerPage({ params }: { params: Promise<{ id: string }> }) {
  const sofreh = getSofreh((await params).id)
  if (!sofreh) notFound()
  return <Owner id={sofreh.id} name={sofreh.name} themeVars={carpetThemeEnabled() ? await sofrehThemeStyle(sofreh) : undefined} />
}
