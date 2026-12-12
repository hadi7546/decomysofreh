import { notFound, redirect } from "next/navigation"

import { AdminLogin } from "@/components/admin/login"
import { adminSignedIn, isAdminPath } from "@/lib/admin"

export const dynamic = "force-dynamic"

// The stats page merged into the summary; keep old links/bookmarks working.
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!isAdminPath(slug)) notFound()
  if (!(await adminSignedIn())) return <AdminLogin slug={slug} />
  redirect(`/${slug}`)
}
