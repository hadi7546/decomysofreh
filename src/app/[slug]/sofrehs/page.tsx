import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AdminLogin } from "@/components/admin/login"
import { SofrehsPage } from "@/components/admin/sofrehs"
import { adminSignedIn, isAdminPath } from "@/lib/admin"
import { adminStats, recentSofrehs } from "@/lib/db"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت · سفره‌ها", robots: { index: false, follow: false, nocache: true } }

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ q?: string }>
}) {
  const { slug } = await params
  if (!isAdminPath(slug)) notFound()
  if (!(await adminSignedIn())) return <AdminLogin slug={slug} />
  const { q } = await searchParams
  return <SofrehsPage recent={recentSofrehs()} totalSofrehs={adminStats().sofrehs} initialQuery={q ?? ""} />
}
