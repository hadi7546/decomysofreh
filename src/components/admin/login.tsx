"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export function AdminLogin({ slug }: { slug: string }) {
  const router = useRouter()
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError("")
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, password }),
    }).catch(() => null)
    setBusy(false)
    if (!res?.ok) {
      const data = await res?.json().catch(() => null)
      return setError(data?.error ?? "اینترنت قطع شد، دوباره امتحان کن.")
    }
    router.refresh()
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5">
      <form onSubmit={submit} className="space-y-4 rounded-2xl border bg-card p-5">
        <h1 className="text-xl font-bold">ورود مدیر</h1>
        <div className="space-y-2">
          <Label htmlFor="admin-password">رمز</Label>
          <Input id="admin-password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 text-base" />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" size="xl" className="w-full" loading={busy}>
          ورود
        </Button>
      </form>
    </main>
  )
}
