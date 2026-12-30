"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { SectionCard } from "./primitives"
import { assignedRoles, roles, type Role } from "./roles"
import { when } from "./common"

const tabs = { accounts: "حساب‌ها", sessions: "نشست‌ها", audit: "تاریخچه" }
type Tab = keyof typeof tabs
type Account = { username: string; role: Role }
type Session = Account & { id: string; expiresAt: number; current: boolean }
type Event = { id: number; username: string; action: string; target: string; createdAt: number }
type Data = { admins?: Account[]; sessions?: Session[]; events?: Event[]; more?: boolean }
type Change = { title: string; method: "DELETE" | "PATCH" | "POST"; body: Record<string,string> }

const actions: Record<string,string> = {
  "POST /api/admin/login": "ورود", "POST /api/admin/logout": "خروج",
  "POST /api/admin/accounts": "ساخت حساب", "PATCH /api/admin/accounts": "تغییر نقش",
  "DELETE /api/admin/accounts": "حذف حساب", "DELETE /api/admin/sessions": "پایان نشست",
  "POST /api/admin/video": "تنظیم ویدیو", "POST /api/admin/audio": "تنظیم صدا",
  "POST /api/admin/ticket-workflow": "پیگیری گفتگو",
}

function RoleSelect({ account, onChange }: { account?: Account; onChange?: (role: string) => void }) {
  return <select name="role" aria-label={account ? "نقش " + account.username : "نقش جدید"}
    className="h-10 rounded-xl border bg-background px-2 text-sm" value={account?.role}
    defaultValue={account ? undefined : "support"} onChange={e => onChange?.(e.target.value)}>
    {assignedRoles.map(r => <option key={r} value={r}>{roles[r]}</option>)}
  </select>
}

function Confirm({ change, tab, close }: { change: Change; tab: Tab; close: (saved: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} aria-labelledby="access-confirm" onCancel={e => {
    e.preventDefault()
    if (!busy) close(false)
  }} className="fixed inset-0 m-auto w-[min(92vw,24rem)] rounded-2xl border bg-card p-5 text-foreground backdrop:bg-black/60">
    <form className="space-y-4" onSubmit={async e => {
      e.preventDefault()
      if (busy) return
      setBusy(true)
      const form = e.currentTarget
      const confirmPassword = new FormData(form).get("confirmPassword")
      form.reset()
      const res = await fetch("/api/admin/" + tab, {
        method: change.method, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...change.body, confirmPassword }),
      }).catch(() => null)
      if (res?.ok) return close(true)
      const data = await res?.json().catch(() => null)
      setError(data?.error ?? "تغییر ذخیره نشد. دوباره تلاش کنید.")
      setBusy(false)
    }}>
      <h3 id="access-confirm" className="font-bold">{change.title}</h3>
      <label className="block text-sm">رمز مدیر اصلی
        <Input required type="password" autoComplete="current-password" name="confirmPassword" className="mt-2" />
      </label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" loading={busy} disabled={busy}>تأیید تغییر</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => close(false)}>انصراف</Button>
      </div>
    </form>
  </dialog>
}

export function AccessPanel() {
  const [tab,setTab] = useState<Tab>("accounts")
  const [offset,setOffset] = useState(0)
  const [revision,reload] = useState(0)
  const [data,setData] = useState<Data | null>(null)
  const [failed,setFailed] = useState(false)
  const [change,setChange] = useState<Change | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    setData(null)
    setFailed(false)
    fetch("/api/admin/" + tab + "?offset=" + offset, {signal: controller.signal})
      .then(res => res.ok ? res.json() : Promise.reject())
      .then(d => { if (!controller.signal.aborted) setData(d) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [tab,offset,revision])

  return <SectionCard title="دسترسی مدیران" description="فقط مالک می‌تواند نقش‌ها و نشست‌ها را مدیریت کند و تاریخچه را ببیند.">
    <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
      {(Object.keys(tabs) as Tab[]).map(t => <button key={t} aria-pressed={tab === t}
        className="rounded-lg py-2 text-sm aria-pressed:bg-card aria-pressed:font-bold aria-pressed:text-gold"
        onClick={() => {setTab(t); setOffset(0)}}>{tabs[t]}</button>)}
    </div>
    {failed ? <button className="text-destructive" onClick={() => reload(n => n+1)}>دریافت نشد، تلاش دوباره</button> : !data && <Spinner />}
    {tab === "accounts" && data?.admins && <div className="space-y-3">
      {data.admins.map(a => <div key={a.username} className="flex flex-wrap items-center gap-2 border-b pb-3">
        <bdi dir="ltr" className="min-w-0 flex-1 truncate text-sm">@{a.username}</bdi>
        <RoleSelect account={a} onChange={role => setChange({method:"PATCH",title:`نقش ${a.username} به «${roles[role as Role]}» تغییر کند؟ نشست‌های این حساب بسته می‌شوند.`,body:{username:a.username,role}})} />
        <Button variant="outline" size="sm" onClick={() => setChange({method:"DELETE",title:`حساب ${a.username} حذف شود؟`,body:{username:a.username}})}>حذف</Button>
      </div>)}
      <p className="text-xs leading-6 text-muted-foreground">مدیر به همهٔ بخش‌ها جز مدیریت دسترسی‌ها دسترسی دارد. پشتیبان پیام‌ها و سفارش‌ها را می‌بیند، مالی به سفارش‌ها و امور مالی دسترسی دارد و تحلیلگر فقط آمار را می‌بیند.</p>
      <form className="grid gap-2 sm:grid-cols-2" onSubmit={e => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        const username = String(form.get("username")).trim().toLowerCase().replace(/^@/,"")
        const role = String(form.get("role"))
        setChange({method:"POST",title:`حساب ${username} با نقش «${roles[role as Role]}» ساخته شود؟`,body:{username,role,password:String(form.get("password"))}})
        e.currentTarget.reset()
      }}>
        <Input name="username" required dir="ltr" autoCapitalize="none" autoComplete="off" placeholder="username" aria-label="نام کاربری ادمین" />
        <Input name="password" required type="password" minLength={8} autoComplete="new-password" placeholder="رمز حداقل ۸ حرف" aria-label="رمز ادمین" />
        <RoleSelect />
        <Button type="submit">ساختن ادمین</Button>
      </form>
    </div>}
    {tab === "sessions" && data?.sessions?.map(s => <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-3 text-sm">
      <div><bdi>{s.username || "مدیر اصلی"}</bdi> · {roles[s.role]}
        <p className="text-xs text-muted-foreground">انقضا {when(s.expiresAt)}</p>
      </div>
      {s.current ? <span className="text-gold">نشست فعلی</span> :
        <Button variant="outline" size="sm" onClick={() => setChange({method:"DELETE",title:`نشست ${s.username || "مدیر اصلی"} پایان یابد؟`,body:{id:s.id}})}>پایان نشست</Button>}
    </div>)}
    {tab === "audit" && data?.events && <>
      <div className="max-h-96 divide-y overflow-auto text-sm" tabIndex={0}>
        {data.events.map(e => <div key={e.id} className="space-y-1 py-3 [overflow-wrap:anywhere]">
          <bdi>{actions[e.action] ?? e.action}</bdi> <bdi className="text-gold">{e.target}</bdi>
          <div className="text-xs text-muted-foreground"><bdi>{e.username || "مدیر اصلی"}</bdi> · {when(e.createdAt)}</div>
        </div>)}
        {!data.events.length && "هنوز عملیاتی ثبت نشده."}
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="outline" disabled={!offset} onClick={() => setOffset(offset-50)}>جدیدتر</Button>
        <Button variant="outline" disabled={!data.more} onClick={() => setOffset(offset+50)}>قدیمی‌تر</Button>
      </div>
    </>}
    {change && <Confirm tab={tab} change={change} close={saved => {setChange(null); if (saved) reload(n => n+1)}} />}
  </SectionCard>
}
