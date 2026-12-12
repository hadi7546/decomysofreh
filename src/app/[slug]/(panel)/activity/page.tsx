import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { ActivityPage } from "@/components/admin/activity"
import { AdminLogin } from "@/components/admin/login"
import { adminSignedIn, isAdminPath } from "@/lib/admin"
import { adminActivity, adminCounts, hourlyActivity, recentItems } from "@/lib/db"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت · فعالیت", robots: { index: false, follow: false, nocache: true } }

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!isAdminPath(slug)) notFound()
  if (!(await adminSignedIn())) return <AdminLogin slug={slug} />
  return <ActivityPage hourly={hourlyActivity("today")} series={adminActivity()} items={recentItems()} totalItems={adminCounts().items} />
}
