import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AdminDashboard, AdminLogin } from "@/components/admin"
import { adminSignedIn, isAdminPath } from "@/lib/admin"
import { adminActivity, adminExtraStats, adminStats, audioEnabled, designDistribution, fileUploadEnabled, hourlyActivity, itemTypeDistribution, listContacts, recentItems, recentSofrehs, reportedItems, topGuests, topSofrehs, totalFileBytes, totalFiles, totalGuests } from "@/lib/db"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت", robots: { index: false, follow: false, nocache: true } }

export default async function AdminPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!isAdminPath(slug)) notFound()
  if (!(await adminSignedIn())) return <AdminLogin slug={slug} />
  return <AdminDashboard stats={adminStats()} extra={adminExtraStats()} series={adminActivity()} recent={recentSofrehs()} items={recentItems()} top={topSofrehs()} topGuests={topGuests()} reported={reportedItems()} contacts={listContacts()} fileUploadEnabled={fileUploadEnabled()} audioEnabled={audioEnabled()} itemTypes={itemTypeDistribution()} designs={designDistribution()} hourly={hourlyActivity("today")} totalGuests={totalGuests()} totalFiles={totalFiles()} totalFileBytes={totalFileBytes()} />
}
