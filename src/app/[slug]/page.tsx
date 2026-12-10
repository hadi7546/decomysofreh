import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AdminDashboard, AdminLogin } from "@/components/admin"
import { adminSignedIn, isAdminPath } from "@/lib/admin"
import { adminActivity, adminStats, designDistribution, fileUploadEnabled, hourlyActivity, itemTypeDistribution, listContacts, recentItems, recentSofrehs, topSofrehs, totalFileBytes, totalFiles, totalGuests } from "@/lib/db"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت", robots: { index: false, follow: false, nocache: true } }

export default async function AdminPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!isAdminPath(slug)) notFound()
  if (!(await adminSignedIn())) return <AdminLogin slug={slug} />
  return <AdminDashboard stats={adminStats()} series={adminActivity()} recent={recentSofrehs()} items={recentItems()} top={topSofrehs()} contacts={listContacts()} fileUploadEnabled={fileUploadEnabled()} itemTypes={itemTypeDistribution()} designs={designDistribution()} hourly={hourlyActivity()} totalGuests={totalGuests()} totalFiles={totalFiles()} totalFileBytes={totalFileBytes()} cloudflareConfigured={!!process.env.CLOUDFLARE_CLIENT_ID && !!process.env.CLOUDFLARE_CLIENT_SECRET && !!process.env.CLOUDFLARE_REDIRECT_URI && !!process.env.CLOUDFLARE_ZONE_ID} cloudflareZoneName={process.env.CLOUDFLARE_ZONE_NAME} />
}
