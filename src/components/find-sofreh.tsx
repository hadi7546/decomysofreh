"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { parseSofrehId } from "@/lib/find"
import { ownerLogin } from "@/lib/owner-key"

export function UsernameLogin({ idPrefix = "find-", bare = false }: { idPrefix?: string; bare?: boolean }) {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [loginError, setLoginError] = useState("")
  async function login(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setLoginError("")
    const linkId = /\/s\//.test(username) ? parseSofrehId(username) : null
    let d: { id?: string; error?: string } | null = linkId ? { id: linkId } : null
    if (!d) {
      const u = username.trim().toLowerCase().replace(/^@/, "")
      const res = await fetch("/api/owner/by-username?username=" + encodeURIComponent(u)).catch(() => null)
      d = await res?.json().catch(() => null)
      if (!res?.ok || !d?.id) { setBusy(false); return setLoginError(d?.error ?? "این نام کاربری پیدا نشد. اگه نام کاربری نداری، لینک سفره‌ت رو بچسبون.") }
    }
    const r = await ownerLogin(d!.id!, password).catch(() => ({ error: "اینترنت قطع شد، دوباره امتحان کن." }))
    setBusy(false)
    if (r.error) return setLoginError(r.error)
    location.href = "/s/" + d!.id + "/owner"
  }
  return (
    <form onSubmit={login} className={bare ? "space-y-3" : "mt-8 space-y-3 rounded-2xl border bg-card p-4"}>
      {!bare && <p className="text-[15px] font-bold">ورود با نام کاربری یا لینک سفره</p>}
      <div className="space-y-2"><Label htmlFor={idPrefix + "username"}>نام کاربری یا لینک سفره</Label><Input id={idPrefix + "username"} dir="ltr" autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={(e)=>setUsername(e.target.value)} className="h-12 text-left" /></div>
      <div className="space-y-2"><Label htmlFor={idPrefix + "password"}>رمز</Label><Input id={idPrefix + "password"} type="password" autoComplete="current-password" value={password} onChange={(e)=>setPassword(e.target.value)} className="h-12" /></div>
      {loginError && (
        <div role="alert" className="space-y-1">
          <p className="text-sm text-destructive">{loginError}</p>
          <p className="text-xs leading-6 text-muted-foreground">مطمئنی رمز همین سفره‌ست؟ اگه چند سفره داری، نام کاربری یا لینک همون یکی رو بزن؛ فارسی و انگلیسی کیبورد رو هم چک کن.</p>
        </div>
      )}
      <Button type="submit" size="xl" className="w-full" loading={busy} disabled={!username.trim() || !password}>وارد شو</Button>
    </form>
  )
}

