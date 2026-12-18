"use client"

import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Logo } from "@/components/logo"
import { Label } from "@/components/ui/label"

export function AdminLogin({ slug }: { slug: string }) {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const submitting = useRef(false)
  // Until hydration the button must not submit natively: a pre-hydration
  // click reloads the login page (GET) and wipes the typed password,
  // which under load looked like the button ignoring clicks.
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    // One attempt only: every extra POST rotates the admin session and
    // invalidates the cookie an in-flight refresh is carrying, which
    // bounced the panel straight back to this form.
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setError("")
    let res: Response | null = null
    let data: { error?: string; code?: string; retryAfterMs?: number } | null = null
    for (let attempt = 0; attempt < 8; attempt++) {
      res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, username: username.trim().toLowerCase().replace(/^@/, ""), password }),
      }).catch(() => null)
      data = await res?.json().catch(() => null)
      if (!res || res.status !== 429 || data?.code !== "busy" || attempt === 7) break
      await new Promise((r) => setTimeout(r, (data?.retryAfterMs ?? 3000) + Math.random() * 1500))
    }
    if (!res?.ok) {
      submitting.current = false
      setBusy(false)
      return setError(data?.error ?? "اینترنت قطع شد، دوباره امتحان کن.")
    }
    // Hard navigation, busy held until the page is gone: router.refresh()
    // could repaint the signed-out form from the client router cache
    // while the new cookie was already set, inviting more clicks.
    window.location.assign(window.location.pathname)
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5">
      <form aria-busy={busy} onSubmit={submit} className="space-y-5 rounded-3xl border bg-card p-6 shadow-xl shadow-black/5 sm:p-8">
        <div className="flex items-center gap-3 border-b pb-5">
          <Logo className="size-14" />
          <div>
            <h1 className="text-xl font-extrabold">ورود به پنل مدیریت</h1>
            <p className="mt-1 text-sm text-muted-foreground">سفره‌مو بچین</p>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="admin-username">نام کاربری</Label>
          <p className="text-xs text-muted-foreground">برای ورود مدیر اصلی این قسمت را خالی بگذارید.</p>
          <Input id="admin-username" dir="ltr" autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} className="h-11 text-left text-base" />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="admin-password">رمز عبور</Label>
            <button type="button" className="min-h-10 text-sm text-gold" aria-controls="admin-password" aria-pressed={visible} onClick={() => setVisible(v => !v)}>
              {visible ? "پنهان کردن رمز" : "نمایش رمز"}
            </button>
          </div>
          <Input id="admin-password" type={visible ? "text" : "password"} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 text-base" />
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" size="xl" className="w-full" loading={busy} disabled={!ready}>
          ورود
        </Button>
      </form>
    </main>
  )
}
