import { checkAdminPage } from "@/components/admin/page-access"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AdminLogin } from "@/components/admin/login"
import { AdminHost } from "@/components/admin/app"
import { getAdminSession, getAdminSofrehs } from "@/lib/backend"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت · سفره‌ها", robots: { index: false, follow: false, nocache: true } }

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const session = await getAdminSession(slug)
  if (!session?.isAdminPath) notFound()
  if (!session.signedIn) return <AdminLogin slug={slug} />
  checkAdminPage(slug, session.role, "sofrehs")
  const props = await getAdminSofrehs(slug)
  if (!props) return <AdminLogin slug={slug} />
  return <AdminHost initial="sofrehs" initialProps={props as unknown as Record<string, unknown>} />
}
