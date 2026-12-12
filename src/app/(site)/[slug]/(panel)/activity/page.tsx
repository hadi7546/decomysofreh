import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { ActivityPage } from "@/components/admin/activity"
import { AdminLogin } from "@/components/admin/login"
import { getAdminActivity, getAdminSession } from "@/lib/backend"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت · فعالیت", robots: { index: false, follow: false, nocache: true } }

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const session = await getAdminSession(slug)
  if (!session?.isAdminPath) notFound()
  if (!session.signedIn) return <AdminLogin slug={slug} />
  const props = await getAdminActivity(slug)
  if (!props) return <AdminLogin slug={slug} />
  return <ActivityPage {...props} />
}
