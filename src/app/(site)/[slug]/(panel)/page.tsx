import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AdminLogin } from "@/components/admin/login"
import { SummaryPage } from "@/components/admin/summary"
import { getAdminSession, getAdminSummary } from "@/lib/backend"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت", robots: { index: false, follow: false, nocache: true } }

export default async function AdminPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const session = await getAdminSession(slug)
  if (!session?.isAdminPath) notFound()
  if (!session.signedIn) return <AdminLogin slug={slug} />
  const props = await getAdminSummary(slug)
  if (!props) return <AdminLogin slug={slug} />
  return <SummaryPage {...props} slug={slug} />
}
