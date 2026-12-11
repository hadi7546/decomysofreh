import type { ReactNode } from "react"

import { AdminHeader } from "@/components/admin/header"
import { AdminNav } from "@/components/admin/nav"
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
    <div className="mx-auto w-full max-w-6xl px-5 pb-16">
      <AdminHeader />
      <div className="sticky top-0 z-10 -mx-5 border-b bg-background/90 px-5 py-2 backdrop-blur lg:hidden">
        <AdminNav slug={slug} reported={extra.reportedItems} unread={stats.unread} variant="top" />
      </div>
      <div className="flex gap-8 pt-6">
        <aside className="hidden w-52 shrink-0 lg:block">
          <div className="sticky top-6">
            <AdminNav slug={slug} reported={extra.reportedItems} unread={stats.unread} variant="sidebar" />
          </div>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  )
}
