import type { ReactNode } from "react"

import { AdminShell } from "@/components/admin/shell"
import { adminSignedIn, isAdminPath } from "@/lib/admin"
import { adminExtraStats, adminStats } from "@/lib/db"

export default async function AdminLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params
  // Outside the admin (wrong slug, or not signed in) the pages render bare,
  // exactly like today: the login form, or a plain 404.
  if (!isAdminPath(slug) || !(await adminSignedIn())) return <>{children}</>
  const stats = adminStats()
  const extra = adminExtraStats()
  return (
    <AdminShell slug={slug} reported={extra.reportedItems} unread={stats.unread}>
      {children}
    </AdminShell>
  )
}
