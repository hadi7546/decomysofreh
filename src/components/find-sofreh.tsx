"use client"

import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { parseSofrehId } from "@/lib/find"
import { kdf, type KdfParams, ownerLogin } from "@/lib/owner-key"

type Lookup = { id: string; params?: KdfParams } | { error: string }

async function resolveOwner(linkId: string | null, username: string): Promise<Lookup> {
  if (linkId) return { id: linkId, params: await kdf(linkId) }
  const res = await fetch("/api/owner/by-username?username=" + encodeURIComponent(username)).catch(() => null)
  const data = await res?.json().catch(() => null)
  if (!res?.ok || !data?.id) {
    return { error: data?.error ?? "این نام کاربری پیدا نشد. اگه نام کاربری نداری، لینک سفره‌ت رو بچسبون." }
  }
  const params = (data.kdfSalt === null || typeof data.kdfSalt === "string") && typeof data.iterations === "number"
    ? { kdfSalt: data.kdfSalt, iterations: data.iterations } : undefined
  return { id: data.id, params }
}

export function UsernameLogin({ idPrefix = "find-", bare = false }: { idPrefix?: string; bare?: boolean }) {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [loginError, setLoginError] = useState("")
  const linkId = /\/s\//.test(username) ? parseSofrehId(username) : null
  const normalized = linkId ? "" : username.trim().toLowerCase().replace(/^@/, "")
  const key = linkId ? "id:" + linkId : "username:" + normalized
  const pending = useRef<{ key: string; result: Promise<Lookup | null> } | null>(null)

  useEffect(() => {
    // Oldest usernames are 3 chars; shorter input cannot resolve, so
    // don't spend the by-username rate limit (60/10min) on it.
    if (busy || (!linkId && normalized.length < 3) || pending.current?.key === key) return
    const timer = setTimeout(() => {
      pending.current = { key, result: resolveOwner(linkId, normalized).catch(() => null) }
    }, 600)
    return () => clearTimeout(timer)
  }, [busy, key, linkId, normalized])

  async function login(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setLoginError("")
    try {
      const cached = pending.current?.key === key ? await pending.current.result : null
      let d = cached
      if (!d || "error" in d) {
        const result = resolveOwner(linkId, normalized)
        pending.current = { key, result: result.catch(() => null) }
        d = await result
      }
      if ("error" in d) return setLoginError(d.error)
      const r = await ownerLogin(d.id, password, d.params)
      if (r.error) return setLoginError(r.error)
      location.href = "/s/" + d.id + "/owner"
    } catch {
      setLoginError("اینترنت قطع شد، دوباره امتحان کن.")
    } finally {
      setBusy(false)
    }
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

