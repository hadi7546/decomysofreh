import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AdminLogin } from "@/components/admin/login"
import { StatsPage } from "@/components/admin/stats"
import { adminSignedIn, isAdminPath } from "@/lib/admin"
import { adminExtraStats, adminStats, designDistribution, itemTypeDistribution, topGuests, topSofrehs, totalFileBytes, totalFiles, totalGuests } from "@/lib/db"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت · آمار", robots: { index: false, follow: false, nocache: true } }

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!isAdminPath(slug)) notFound()
  if (!(await adminSignedIn())) return <AdminLogin slug={slug} />
  return <StatsPage stats={adminStats()} extra={adminExtraStats()} totalGuests={totalGuests()} totalFiles={totalFiles()} totalFileBytes={totalFileBytes()} itemTypes={itemTypeDistribution()} designs={designDistribution()} top={topSofrehs()} topGuests={topGuests()} />
}
