import { checkAdminPage } from "@/components/admin/page-access"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AdminHost } from "@/components/admin/app"
import { AdminLogin } from "@/components/admin/login"
import { getAdminActivity, getAdminSession } from "@/lib/backend"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت · فعالیت", robots: { index: false, follow: false, nocache: true } }

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const session = await getAdminSession(slug)
  if (!session?.isAdminPath) notFound()
  if (!session.signedIn) return <AdminLogin slug={slug} />
  checkAdminPage(slug, session.role, "activity")
  const props = await getAdminActivity(slug)
  if (!props) return <AdminLogin slug={slug} />
  return <AdminHost initial="activity" initialProps={props as unknown as Record<string, unknown>} />
}
