import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AdminLogin } from "@/components/admin/login"
import { AdminHost } from "@/components/admin/app"
import { getAdminContacts, getAdminSession } from "@/lib/backend"

export const dynamic = "force-dynamic"

export const metadata: Metadata = { title: "مدیریت · پیام‌ها", robots: { index: false, follow: false, nocache: true } }

// One ticket on its own page: /<slug>/contacts/<id>. Same props as the
// list; the ticket page picks its ticket out of them (paging older
// ones in client-side when it is not in the newest page).
export default async function Page({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug } = await params
  const session = await getAdminSession(slug)
  if (!session?.isAdminPath) notFound()
  if (!session.signedIn) return <AdminLogin slug={slug} />
  const props = await getAdminContacts(slug)
  if (!props) return <AdminLogin slug={slug} />
  return <AdminHost initial="contact" initialProps={props as unknown as Record<string, unknown>} />
}
