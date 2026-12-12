import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { ContactsPage } from "@/components/admin/contacts"
import { AdminLogin } from "@/components/admin/login"
import { adminSignedIn, isAdminPath } from "@/lib/admin"
import { adminCounts, listContacts } from "@/lib/db"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت · پیام‌ها", robots: { index: false, follow: false, nocache: true } }

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!isAdminPath(slug)) notFound()
  if (!(await adminSignedIn())) return <AdminLogin slug={slug} />
  const counts = adminCounts()
  return <ContactsPage contacts={listContacts(20)} totalContacts={counts.contacts} unread={counts.unread} />
}
