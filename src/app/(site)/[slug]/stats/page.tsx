import { notFound, redirect } from "next/navigation"

import { AdminLogin } from "@/components/admin/login"
import { getAdminSession } from "@/lib/backend"

export const dynamic = "force-dynamic"

// The stats page merged into the summary; keep old links/bookmarks working.
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const session = await getAdminSession(slug)
  if (!session?.isAdminPath) notFound()
  if (!session.signedIn) return <AdminLogin slug={slug} />
  redirect(`/${slug}`)
}
