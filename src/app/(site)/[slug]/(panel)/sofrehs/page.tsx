import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AdminLogin } from "@/components/admin/login"
import { SofrehsPage } from "@/components/admin/sofrehs"
import { adminSignedIn, isAdminPath } from "@/lib/admin"
import { adminCounts, recentSofrehs } from "@/lib/db"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت · سفره‌ها", robots: { index: false, follow: false, nocache: true } }

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!isAdminPath(slug)) notFound()
  if (!(await adminSignedIn())) return <AdminLogin slug={slug} />
  return <SofrehsPage recent={recentSofrehs()} totalSofrehs={adminCounts().sofrehs} />
}
