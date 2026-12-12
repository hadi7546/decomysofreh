import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AdminLogin } from "@/components/admin/login"
import { SettingsPage } from "@/components/admin/settings"
import { adminSignedIn, isAdminPath } from "@/lib/admin"
import { audioEnabled, carpetThemeEnabled, fileUploadEnabled, logicalSofrehCount, maxSofrehs } from "@/lib/db"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت · تنظیمات", robots: { index: false, follow: false, nocache: true } }

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!isAdminPath(slug)) notFound()
  if (!(await adminSignedIn())) return <AdminLogin slug={slug} />
  return <SettingsPage fileUploadEnabled={fileUploadEnabled()} audioEnabled={audioEnabled()} carpetThemeEnabled={carpetThemeEnabled()} maxSofrehs={maxSofrehs()} sofrehCount={logicalSofrehCount()} />
}
