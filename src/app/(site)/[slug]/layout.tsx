import type { ReactNode } from "react"
import { notFound } from "next/navigation"
import { AdminShell } from "@/components/admin/shell"
import { getAdminSession } from "@/lib/backend"
import { AdminRouteAttr } from "@/components/admin/route-attr"

export default async function AdminLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const session = await getAdminSession(slug)
  // Wrong slug is a plain 404, decided here above the panel loading
  // boundary so the status stays a real 404 instead of a streamed 200.
  if (!session?.isAdminPath) notFound()
  // Not signed in: pages render bare, exactly like today (the login form).
  if (!session.signedIn || !session.counts) return <>{children}</>
  return (
    <>
      <AdminRouteAttr />
      <AdminShell slug={slug} counts={session.counts}>
        {children}
      </AdminShell>
    </>
  )
}
