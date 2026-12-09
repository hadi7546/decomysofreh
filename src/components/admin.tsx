"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"

import { fa } from "@/components/sofreh"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { ContactMessage } from "@/lib/db"
import { cn } from "@/lib/utils"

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

type Stats = { sofrehs: number; items: number; sofrehsToday: number; itemsToday: number; unread: number }
type Recent = { id: string; name: string; design: string; created_at: number; items: number }

const when = (t: number) =>
  new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" }).format(t)

export function AdminDashboard({ stats, recent, contacts }: { stats: Stats; recent: Recent[]; contacts: ContactMessage[] }) {
  const router = useRouter()
  const [busyId, setBusyId] = useState<string | null>(null)

  async function markRead(id: string, read: boolean) {
    setBusyId(id)
    await fetch("/api/admin/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, read }) }).catch(() => null)
    setBusyId(null)
    router.refresh()
  }

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => null)
    router.refresh()
  }

  const tiles = [
    ["سفره‌ها", stats.sofrehs],
    ["هدیه‌های گذاشته‌شده", stats.items],
    ["سفره‌های امروز", stats.sofrehsToday],
    ["هدیه‌های امروز", stats.itemsToday],
  ] as const

  return (
    <main className="mx-auto w-full max-w-4xl px-5 pt-6 pb-16">
      <header className="flex h-10 items-center justify-between">
        <h1 className="text-xl font-bold">مدیریت سفره‌مو بچین</h1>
        <Button variant="ghost" size="sm" onClick={logout}>
          خروج
        </Button>
      </header>

      <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map(([label, n]) => (
          <div key={label} className="rounded-2xl border bg-card p-4">
            <p className="text-2xl font-extrabold">{fa(n)}</p>
            <p className="mt-1 text-sm text-muted-foreground">{label}</p>
          </div>
        ))}
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-bold">
          پیام‌های ارتباط
          {stats.unread > 0 && <span className="ms-2 text-sm font-medium text-gold">{fa(stats.unread)} نخونده</span>}
        </h2>
        {contacts.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">هنوز پیامی نیومده.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {contacts.map((c) => (
              <li key={c.id} className={cn("rounded-2xl border bg-card p-4", c.read ? "opacity-70" : "border-gold/40")}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 text-sm text-muted-foreground">
                    <span className="text-foreground">{c.contact || "بی‌نام"}</span>
                    <span className="mx-2">·</span>
                    {when(c.created_at)}
                  </div>
                  <Button variant="ghost" size="sm" loading={busyId === c.id} onClick={() => markRead(c.id, !c.read)}>
                    {c.read ? "نخونده" : "خونده شد"}
                  </Button>
                </div>
                <p className="mt-2 text-[15px] leading-7 whitespace-pre-wrap">{c.message}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-bold">سفره‌های اخیر</h2>
        {recent.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">هنوز سفره‌ای ساخته نشده.</p>
        ) : (
          <ul className="mt-3 divide-y rounded-2xl border bg-card">
            {recent.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <Link href={"/s/" + s.id} className="font-medium hover:text-gold">
                    سفره‌ی {s.name}
                  </Link>
                  <p className="text-xs text-muted-foreground">{when(s.created_at)}</p>
                </div>
                <span className="shrink-0 text-sm text-muted-foreground">{fa(s.items)} هدیه</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
