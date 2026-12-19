"use client"

import { useState } from "react"

import { PasswordChecklist, passwordChecks } from "@/components/password-checklist"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { deriveKeys, importPrivatePkcs8, newSalt, wrapPrivatePkcs8 } from "@/lib/e2e"
import { parseSofrehId } from "@/lib/find"
import { ownerLogin, saveKey } from "@/lib/owner-key"
import { isRecoveryCode, recoveryEnrollment, unwrapWithRecoveryCode } from "@/lib/recovery"

export function UsernameLogin({ idPrefix = "find-", bare = false }: { idPrefix?: string; bare?: boolean }) {
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [loginError, setLoginError] = useState("")
  const [forgot, setForgot] = useState(false)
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
  if (forgot) {
    return (
      <div className={bare ? "space-y-3" : "mt-8 space-y-3 rounded-2xl border bg-card p-4"}>
        <ForgotPassword idPrefix={idPrefix} initialUsername={username} onBack={() => setForgot(false)} />
      </div>
    )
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
      <button type="button" onClick={() => setForgot(true)} className="w-full text-center text-sm text-muted-foreground transition hover:text-foreground">رمز رو فراموش کردم</button>
    </form>
  )
}

function ForgotPassword({ idPrefix, initialUsername, onBack }: { idPrefix: string; initialUsername: string; onBack: () => void }) {
  const [username, setUsername] = useState(initialUsername.replace(/^@/, ""))
  const [code, setCode] = useState("")
  const [step, setStep] = useState<"code" | "password" | "done">("code")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [verified, setVerified] = useState<{ id: string; privatePkcs8: string } | null>(null)
  const [password, setPassword] = useState("")
  const [password2, setPassword2] = useState("")
  const [emailSent, setEmailSent] = useState(false)

  async function verify(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("")
    if (!isRecoveryCode(code)) { setBusy(false); return setError("کد بازیابی ۲۶ حرفیه؛ همون کدی که به ایمیلت فرستادیم رو بچسبون.") }
    const res = await fetch("/api/owner/recovery/verify", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: username.trim().toLowerCase().replace(/^@/, ""), code }),
    }).catch(() => null)
    const d = await res?.json().catch(() => null)
    if (!res?.ok || !d?.id || !d?.recoveryWrappedKey) { setBusy(false); return setError(d?.error ?? "اینترنت قطع شد، دوباره امتحان کن.") }
    try {
      const privatePkcs8 = await unwrapWithRecoveryCode(code, d.recoveryWrappedKey)
      setVerified({ id: d.id, privatePkcs8 })
      setStep("password")
    } catch {
      setError("نام کاربری یا کد بازیابی درست نیست.")
    }
    setBusy(false)
  }

  async function reset(e: React.FormEvent) {
    e.preventDefault()
    if (!verified) return
    if (!passwordChecks(password).every((c) => c.ok)) return setError("رمز باید حداقل ۸ حرف باشه و حرف و عدد و کاراکتر ویژه داشته باشه.")
    if (password !== password2) return setError("رمز و تکرارش یکی نیستن.")
    setBusy(true); setError("")
    const kdfSalt = newSalt()
    const { authKey, wrapKey } = await deriveKeys(password, kdfSalt)
    const wrappedKey = await wrapPrivatePkcs8(wrapKey, verified.privatePkcs8)
    const enroll = await recoveryEnrollment(verified.privatePkcs8)
    const res = await fetch("/api/owner/recovery/reset", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: username.trim().toLowerCase().replace(/^@/, ""), code,
        kdfSalt, authKey, wrappedKey,
        recoveryWrappedKey: enroll.recoveryWrappedKey, recoveryCodeHash: enroll.recoveryCodeHash, recoveryCode: enroll.code,
      }),
    }).catch(() => null)
    const d = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok) return setError(d?.error ?? "اینترنت قطع شد، دوباره امتحان کن.")
    await saveKey(verified.id, await importPrivatePkcs8(verified.privatePkcs8))
    setEmailSent(!!d.emailSent)
    setStep("done")
  }

  if (step === "done" && verified) {
    return (
      <div className="space-y-3">
        <p className="text-[15px] font-bold">رمز جدیدت ثبت شد</p>
        <p className="text-sm leading-7 text-muted-foreground">
          {emailSent
            ? "کد بازیابی قبلی دیگه کار نمی‌کنه و کد جدید رو به ایمیلت فرستادیم. اون ایمیل رو نگه دار."
            : "کد بازیابی قبلی دیگه کار نمی‌کنه. کد جدید رو نتونستیم ایمیل کنیم؛ از تنظیمات سفره دوباره بسازش."}
        </p>
        <Button size="xl" className="w-full" onClick={() => { location.href = "/s/" + verified.id + "/owner" }}>برو به سفره‌ام</Button>
      </div>
    )
  }
  if (step === "password") {
    const allOk = passwordChecks(password).every((c) => c.ok) && password === password2 && password.length > 0
    return (
      <form onSubmit={reset} className="space-y-3">
        <p className="text-[15px] font-bold">رمز جدید بذار</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2"><Label htmlFor={idPrefix + "new-password"}>رمز جدید</Label><Input id={idPrefix + "new-password"} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-12" /></div>
          <div className="space-y-2"><Label htmlFor={idPrefix + "new-password2"}>تکرار رمز</Label><Input id={idPrefix + "new-password2"} type="password" autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} className="h-12" /></div>
        </div>
        <PasswordChecklist password={password} password2={password2} />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" size="xl" className="w-full" loading={busy} disabled={busy || !allOk}>ثبت رمز جدید</Button>
      </form>
    )
  }
  return (
    <form onSubmit={verify} className="space-y-3">
      <p className="text-[15px] font-bold">رمز رو فراموش کردی؟</p>
      <p className="text-sm leading-7 text-muted-foreground">نام کاربری و کد بازیابی‌ای که به ایمیلت فرستادیم رو بزن تا رمز جدید بذاری. اگه ایمیلی نداده بودی، راهی برای برگردوندن رمز نیست.</p>
      <div className="space-y-2"><Label htmlFor={idPrefix + "forgot-username"}>نام کاربری</Label><Input id={idPrefix + "forgot-username"} dir="ltr" autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} className="h-12 text-left" /></div>
      <div className="space-y-2"><Label htmlFor={idPrefix + "forgot-code"}>کد بازیابی</Label><Input id={idPrefix + "forgot-code"} dir="ltr" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX" className="h-12 text-left font-mono text-sm" /></div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" size="xl" className="w-full" loading={busy} disabled={busy || !username.trim() || !code.trim()}>ادامه</Button>
      <button type="button" onClick={onBack} className="w-full text-center text-sm text-muted-foreground transition hover:text-foreground">برگشت به ورود</button>
    </form>
  )
}
