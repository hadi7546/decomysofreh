import { useEffect, useState } from "react"
import { HeaderBrand } from "@/components/header-brand"
import { jalali } from "@/components/landing"
import { fa, ThemeBackdrop } from "@/components/sofreh"
import { ThemeVarsProvider } from "@/components/theme-context"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { type ThemeVars } from "@/lib/catalog"
import { ownerAuthKey, ownerLogin } from "@/lib/owner-key"

export function Countdown({ unlockAt, count }: { unlockAt: number; count: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  if (now >= unlockAt) {
    return (
      <Button size="xl" className="mt-6 w-full" onClick={() => location.reload()}>
        غروب یلدا شد، پیام‌ها رو باز کن
      </Button>
    )
  }
  const left = Math.floor((unlockAt - now) / 1000)
  const parts = [
    [Math.floor(left / 86400), "روز"],
    [Math.floor((left % 86400) / 3600), "ساعت"],
    [Math.floor((left % 3600) / 60), "دقیقه"],
    [left % 60, "ثانیه"],
  ] as const
  return (
    <div className="mt-6 rounded-2xl border bg-card p-5 text-center">
      <p className="text-[15px] text-muted-foreground">
        {count ? fa(count) + " پیام منتظرته." : "هنوز پیامی نیومده."} پیام‌ها از غروب {jalali(unlockAt)}، شب یلدا، باز می‌شن.
      </p>
      <div className="mt-4 grid grid-cols-4 gap-2">
        {parts.map(([n, label]) => (
          <div key={label} className="rounded-xl bg-muted py-2">
            <div className="text-2xl font-bold text-gold tabular-nums">{fa(n)}</div>
            <div className="text-xs text-muted-foreground">{label}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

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
