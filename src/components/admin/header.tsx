"use client"

import { useRouter } from "next/navigation"
import { useTransition } from "react"

import { Button } from "@/components/ui/button"

export function AdminHeader() {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => null)
    router.refresh()
  }

  return (
    <header className="flex h-14 items-center justify-between gap-2">
      <h1 className="text-xl font-bold">مدیریت سفره‌مو بچین</h1>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="sm" loading={refreshing} onClick={() => startRefresh(() => router.refresh())}>
          به‌روزرسانی
        </Button>
        <Button variant="ghost" size="sm" onClick={logout}>
          خروج
        </Button>
      </div>
    </header>
  )
}
