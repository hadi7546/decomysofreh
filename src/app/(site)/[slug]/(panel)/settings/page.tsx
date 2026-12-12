import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AdminLogin } from "@/components/admin/login"
import { SettingsPage } from "@/components/admin/settings"
import { getAdminSession, getAdminSettings } from "@/lib/backend"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت · تنظیمات", robots: { index: false, follow: false, nocache: true } }

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const session = await getAdminSession(slug)
  if (!session?.isAdminPath) notFound()
  if (!session.signedIn) return <AdminLogin slug={slug} />
  const props = await getAdminSettings(slug)
  if (!props) return <AdminLogin slug={slug} />
  return <SettingsPage {...props} />
}
