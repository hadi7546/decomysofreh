import { KeyRoundIcon } from "lucide-react"
import { useState } from "react"

import { HeaderBrand } from "@/components/header-brand"
import { PasswordChecklist, passwordChecks } from "@/components/password-checklist"
import { fa, ThemeBackdrop } from "@/components/sofreh"
import { ThemeVarsProvider } from "@/components/theme-context"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { toastManager } from "@/components/ui/toast"
import type { ThemeVars } from "@/lib/catalog"
import { changePassword, ownerAuthKey, ownerLogin } from "@/lib/owner-key"

export function Restore({ id, name, restoreUntil, themeVars }: { id: string; name: string; restoreUntil: number; themeVars?: ThemeVars }) {
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const leftHours = Math.max(0, Math.ceil((restoreUntil - Date.now()) / 3600000))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const authKey = await ownerAuthKey(id, password).catch(() => null)
    const res = authKey
      ? await fetch("/api/sofreh/" + id + "/owner/restore", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ authKey }),
        }).catch(() => null)
      : null
    if (res?.ok) return location.reload()
    setBusy(false)
    const d = await res?.json().catch(() => null)
    setError(d?.error ?? "برنگشت، دوباره امتحان کن.")
  }

  return (
    <ThemeVarsProvider vars={themeVars}>
    <main className={"mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6 pb-16" + (themeVars ? " isolate" : "")} style={themeVars as React.CSSProperties}>
      {themeVars && <ThemeBackdrop />}
      <div className="mb-8 self-start"><HeaderBrand /></div>
      <h1 className="text-2xl leading-[1.6] font-extrabold">سفره‌ی {name} حذف شده</h1>
      <p className="mt-1 text-[15px] leading-7 text-muted-foreground">
        هنوز حدود {fa(leftHours)} ساعت فرصت داری برش گردونی. بعد از اون برای همیشه پاک می‌شه. برای برگردوندنش رمزت رو بزن.
      </p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="restore-password">رمز</Label>
          <Input
            id="restore-password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-11 text-base"
            aria-invalid={!!error}
          />
          {error && (
            <p role="alert" className="text-sm text-destructive-foreground">
              {error}
            </p>
          )}
        </div>
        <Button type="submit" size="xl" className="w-full" loading={busy}>
          برگردوندن سفره
        </Button>
      </form>
    </main>
    </ThemeVarsProvider>
  )
}

export function Login({ id, name, onDone, themeVars }: { id: string; name: string; onDone: () => void; themeVars?: ThemeVars }) {
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const r = await ownerLogin(id, password).catch(() => ({ error: "اینترنت قطع شد، دوباره امتحان کن." }))
    setBusy(false)
    if (!r.error) return onDone()
    setError(r.error)
  }

  return (
    <ThemeVarsProvider vars={themeVars}>
    <main className={"mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6 pb-16" + (themeVars ? " isolate" : "")} style={themeVars as React.CSSProperties}>
      {themeVars && <ThemeBackdrop />}
      <div className="mb-8 self-start"><HeaderBrand /></div>
      <h1 className="text-2xl leading-[1.6] font-extrabold">سفره‌ی {name}</h1>
      <p className="mt-1 text-[15px] text-muted-foreground">این صفحه مخصوص خودته. رمزی رو که موقع ساختن سفره گذاشتی وارد کن.</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="password">رمز</Label>
          <Input
            id="password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-11 text-base"
            aria-invalid={!!error}
          />
          {error && (
            <p role="alert" className="text-sm text-destructive-foreground">
              {error}
            </p>
          )}
        </div>
        <Button type="submit" size="xl" className="w-full" loading={busy}>
          ورود
        </Button>
      </form>
    </main>
    </ThemeVarsProvider>
  )
}

// Change password from the logged-in session, no current password
// needed. The session stays valid after the change.
export function ChangePassword({ id }: { id: string }) {
  const [password, setPassword] = useState("")
  const [password2, setPassword2] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const valid = passwordChecks(password).every((c) => c.ok) && password === password2
  return (
    <div className="mt-6 border-t border-foreground/10 pt-5">
      <h3 className="mb-1 flex items-center gap-2 text-base font-bold"><KeyRoundIcon className="size-5" />تغییر رمز</h3>
      <p className="mb-3 text-sm leading-6 text-muted-foreground">
        رمز جدید رو بزن؛ رمز قبلی لازم نیست و بعد از عوض شدنش هم از سفره بیرون نمی‌ری. هشدار: هر کسی که به همین حساب واردشده دسترسی داشته باشه می‌تونه رمز رو عوض کنه، پس گوشی و مرورگرت رو دست کسی نده.
      </p>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!valid || busy) return
          setBusy(true)
          setError(null)
          setDone(false)
          const r = await changePassword(id, password).catch(() => ({ error: "رمز عوض نشد، دوباره امتحان کن." }))
          setBusy(false)
          if (r.error) return setError(r.error)
          setPassword("")
          setPassword2("")
          setDone(true)
          toastManager.add({ title: "رمزت عوض شد.", type: "success" })
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="new-password">رمز جدید</Label>
          <Input id="new-password" type="password" required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 text-base" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="new-password2">تکرار رمز جدید</Label>
          <Input id="new-password2" type="password" required autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} className="h-11 text-base" aria-invalid={password2.length > 0 && password !== password2} />
        </div>
        <PasswordChecklist password={password} password2={password2} />
        {error && <p role="alert" className="text-sm leading-6 text-destructive-foreground">{error}</p>}
        {done && <p className="text-sm font-bold text-gold">رمزت عوض شد. از این به بعد با رمز جدید وارد شو.</p>}
        <Button type="submit" size="xl" className="w-full" loading={busy} disabled={!valid}>تغییر رمز</Button>
      </form>
    </div>
  )
}

export function UnlockKey({ onPassword }: { onPassword: (password: string) => Promise<boolean> }) {
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  return (
    <form
      className="mt-6 space-y-3 rounded-2xl border border-gold/40 bg-card p-5"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(false)
        const ok = await onPassword(password)
        setBusy(false)
        setError(!ok)
      }}
    >
      <p className="text-[15px] leading-7">پیام‌ها رمزنگاری شدن و فقط با رمز خودت باز می‌شن. رمزت رو بزن تا روی این دستگاه باز بشن.</p>
      <Input type="password" required autoComplete="current-password" aria-label="رمز" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 text-base" aria-invalid={error} />
      {error && <p role="alert" className="text-sm text-destructive-foreground">رمز درست نیست.</p>}
      <Button type="submit" size="xl" className="w-full" loading={busy}>
        باز کردن پیام‌ها
      </Button>
    </form>
  )
}
