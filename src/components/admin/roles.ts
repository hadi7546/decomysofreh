import type { AdminPageKey, Destination } from "./pages"

export const roles = {
  owner: "مالک", manager: "مدیر", support: "پشتیبان", finance: "مالی", analyst: "تحلیلگر",
}
export type Role = keyof typeof roles
export const assignedRoles: Exclude<Role, "owner">[] = ["manager", "support", "finance", "analyst"]
export function roleOf(value?: string): Role {
  return value && Object.hasOwn(roles, value) ? value as Role : "analyst"
}
export function home(role: Role): Destination {
  return role === "support" ? "contacts" : role === "finance" ? "paid" : "summary"
}
export function allowed(role: Role, key: AdminPageKey) {
  switch (role) {
    case "owner":
    case "manager": return true
    case "support": return ["contacts", "contact", "orders", "order"].includes(key)
    case "finance": return ["orders", "order", "paid", "gifts", "donations"].includes(key)
    case "analyst": return ["summary", "traffic"].includes(key)
  }
}
