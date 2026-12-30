import { redirect } from "next/navigation"
import { allowed, home, roleOf } from "./roles"
import type { AdminPageKey } from "./pages"

export function checkAdminPage(slug: string, value: string | undefined, page: AdminPageKey) {
  const role = roleOf(value)
  if (allowed(role, page)) return
  const target = home(role)
  redirect(target === "summary" ? `/${slug}` : `/${slug}/${target}`)
}
