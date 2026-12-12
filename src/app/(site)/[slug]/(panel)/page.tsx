import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AdminLogin } from "@/components/admin/login"
import { SummaryPage } from "@/components/admin/summary"
import { adminSignedIn, isAdminPath } from "@/lib/admin"
import { adminActivity, adminExtraStats, adminStats, designDistribution, itemTypeDistribution, recentItems, referralStats, storageStats, topGuests, topSofrehs, totalGuests } from "@/lib/db"
import { serverMetrics } from "@/lib/server-metrics"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت", robots: { index: false, follow: false, nocache: true } }

export default async function AdminPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!isAdminPath(slug)) notFound()
  if (!(await adminSignedIn())) return <AdminLogin slug={slug} />
  return (
    <SummaryPage
      slug={slug}
      stats={adminStats()}
      extra={adminExtraStats()}
      totalGuests={totalGuests()}
      storage={await storageStats()}
      itemTypes={itemTypeDistribution()}
      designs={designDistribution()}
      top={topSofrehs()}
      topGuests={topGuests()}
      referrals={referralStats()}
      series={adminActivity(30)}
      recent={recentItems(8)}
      server={await serverMetrics()}
    />
  )
}
