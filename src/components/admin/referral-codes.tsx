"use client"

import { useEffect, useState } from "react"
import { Link2, Pencil, Plus, Trash2, X } from "lucide-react"

import { fa } from "@/lib/format"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { CopyButton } from "@/components/ui/copy-button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { SectionCard } from "@/components/admin/primitives"

export type ReferralCode = {
  id: string
  code: string
  label: string
  capacity: number
  used: number
  remaining: number
  enabled: boolean
  createdAt: number
  updatedAt: number
  lastUsedAt: number | null
  url: string
}

const jalali = (t: number) =>
  new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" }).format(t)

async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  }).catch(() => null)
  const data = await res?.json().catch(() => null)
  return { res, data }
}

function CodeRow({ code, onChanged }: { code: ReferralCode; onChanged: (codes: ReferralCode[]) => void }) {
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [label, setLabel] = useState(code.label)
  const [slug, setSlug] = useState(code.code)
  const [capacity, setCapacity] = useState(String(code.capacity))
  const [error, setError] = useState("")

  const parsedCapacity = Number(capacity)
  const valid = Number.isInteger(parsedCapacity) && parsedCapacity >= 1 && parsedCapacity <= 1_000_000 && /^[a-z0-9][a-z0-9_-]{2,31}$/.test(slug.trim().toLowerCase())
  const pct = code.capacity > 0 ? Math.min(100, Math.round((code.used / code.capacity) * 100)) : 0
  const exhausted = code.remaining === 0

  async function patch(body: Record<string, unknown>) {
    setBusy(true)
    setError("")
    const { res, data } = await api("/api/admin/referral-codes/" + code.id, { method: "PATCH", body: JSON.stringify(body) })
    setBusy(false)
    if (res?.ok && data?.ok && Array.isArray(data.codes)) {
      onChanged(data.codes)
      setEditing(false)
      return true
    }
    setError(data?.error ?? "نشد، دوباره امتحان کن.")
    return false
  }

  async function remove() {
    setBusy(true)
    const { res, data } = await api("/api/admin/referral-codes/" + code.id, { method: "DELETE" })
    setBusy(false)
    if (res?.ok && data?.ok && Array.isArray(data.codes)) onChanged(data.codes)
    else setError(data?.error ?? "نشد، دوباره امتحان کن.")
  }

  return (
    <div className="rounded-2xl border px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-sm font-bold">{code.label || code.code}</p>
        <Badge variant={!code.enabled ? "outline" : exhausted ? "destructive" : "success"}>
          {!code.enabled ? "غیرفعال" : exhausted ? "تموم شده" : "فعال"}
        </Badge>
        <span className="text-xs text-muted-foreground tabular-nums">
          {fa(code.used)} از {fa(code.capacity)} استفاده شده · {fa(code.remaining)} تا مونده
        </span>
      </div>

      <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className={cn("h-full rounded-full transition-all", exhausted ? "bg-destructive" : "bg-gold")} style={{ width: pct + "%" }} />
      </div>

      <div className="mt-3 flex items-center gap-2">
        <span dir="ltr" className="min-w-0 flex-1 truncate rounded-lg bg-muted/50 px-2.5 py-2 text-left text-xs tabular-nums">
          {code.url}
        </span>
        <CopyButton text={code.url} label="کپی لینک رفرال" variant="outline" size="icon-sm" />
        <button
          type="button"
          role="switch"
          aria-checked={code.enabled}
          aria-label={(code.enabled ? "غیرفعال کردن " : "فعال کردن ") + code.code}
          disabled={busy}
          onClick={() => patch({ enabled: !code.enabled })}
          className={cn(
            "relative h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
            code.enabled ? "border-gold/50 bg-gold" : "border-input bg-muted",
          )}
        >
          <span
            className={cn(
              "absolute top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-background shadow transition-all duration-200",
              code.enabled ? "start-[calc(100%-1.375rem)]" : "start-0.5",
            )}
          >
            {busy && <Spinner className="size-3 text-neutral-700" />}
          </span>
        </button>
        <Button size="icon-sm" variant="ghost" aria-label={"ویرایش " + code.code} disabled={busy} onClick={() => setEditing((v) => !v)}>
          {editing ? <X className="size-4" /> : <Pencil className="size-4" />}
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={"حذف " + code.code}
          disabled={busy}
          className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          onClick={() => setConfirmDelete(true)}
        >
          <Trash2 className="size-4" />
        </Button>
      </div>

      <p className="mt-2 text-xs leading-5 text-muted-foreground">
        ساخته‌شده {jalali(code.createdAt)}
        {code.lastUsedAt ? " · آخرین استفاده " + jalali(code.lastUsedAt) : " · هنوز استفاده نشده"}
      </p>

      {confirmDelete && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2.5">
          <p className="min-w-0 flex-1 text-xs leading-5">این لینک برای همیشه حذف بشه؟ سفره‌هایی که باهاش ساخته شدن سر جاشون می‌مونن.</p>
          <Button size="sm" variant="destructive" disabled={busy} loading={busy} onClick={remove}>
            حذف کن
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmDelete(false)}>
            نه
          </Button>
        </div>
      )}

      {editing && (
        <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8rem_auto]">
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="اسم لینک، مثلاً اینستاگرام" aria-label="اسم لینک" maxLength={80} className="h-9" />
          <Input dir="ltr" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="code" aria-label="کد لینک" className="h-9 text-left tabular-nums" />
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={1_000_000}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            aria-label="ظرفیت لینک"
            className="h-9 text-center tabular-nums"
          />
          <Button
            size="sm"
            className="h-9"
            disabled={busy || !valid}
            loading={busy}
            onClick={() => patch({ label: label.trim(), code: slug.trim().toLowerCase(), capacity: parsedCapacity })}
          >
            ذخیره
          </Button>
        </div>
      )}
      {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
    </div>
  )
}

export function ReferralCodes() {
  const [codes, setCodes] = useState<ReferralCode[] | null>(null)
  const [label, setLabel] = useState("")
  const [slug, setSlug] = useState("")
  const [capacity, setCapacity] = useState("50")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    let live = true
    api("/api/admin/referral-codes").then(({ res, data }) => {
      if (live) setCodes(res?.ok && Array.isArray(data?.codes) ? data.codes : [])
    })
    return () => {
      live = false
    }
  }, [])

  const parsedCapacity = Number(capacity)
  const slugValid = slug.trim() === "" || /^[a-z0-9][a-z0-9_-]{2,31}$/.test(slug.trim().toLowerCase())
  const valid = Number.isInteger(parsedCapacity) && parsedCapacity >= 1 && parsedCapacity <= 1_000_000 && slugValid

  async function create() {
    if (!valid) return
    setBusy(true)
    setError("")
    const { res, data } = await api("/api/admin/referral-codes", {
      method: "POST",
      body: JSON.stringify({ label: label.trim(), code: slug.trim().toLowerCase(), capacity: parsedCapacity }),
    })
    setBusy(false)
    if (res?.ok && data?.ok && Array.isArray(data.codes)) {
      setCodes(data.codes)
      setLabel("")
      setSlug("")
    } else {
      setError(data?.error ?? "نشد، دوباره امتحان کن.")
    }
  }

  const totals = codes
    ? {
        active: codes.filter((c) => c.enabled && c.remaining > 0).length,
        used: codes.reduce((sum, c) => sum + c.used, 0),
        remaining: codes.filter((c) => c.enabled).reduce((sum, c) => sum + c.remaining, 0),
      }
    : null

  return (
    <SectionCard
      title="لینک‌های رفرال"
      description="خودت لینک بساز و ظرفیتش رو تعیین کن؛ هرکی با این لینک بیاد، حتی وقتی ظرفیت عمومی یا ساعتی پره، تا سقف همین لینک می‌تونه سفره بندازه."
      action={<Link2 className="size-5 text-muted-foreground" />}
    >
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8rem_auto]">
        <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="اسم لینک، مثلاً اینستاگرام" aria-label="اسم لینک تازه" maxLength={80} className="h-10" />
        <Input dir="ltr" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="code (اختیاری)" aria-label="کد دلخواه" className="h-10 text-left tabular-nums" />
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          max={1_000_000}
          value={capacity}
          onChange={(e) => setCapacity(e.target.value)}
          aria-label="ظرفیت لینک تازه"
          className="h-10 text-center tabular-nums"
        />
        <Button className="h-10" disabled={busy || !valid} loading={busy} onClick={create}>
          <Plus className="size-4" />
          ساخت لینک
        </Button>
      </div>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">کد رو خالی بذاری خودکار ساخته می‌شه. ظرفیت یعنی چند سفره با این لینک ساخته بشه.</p>
      {error && <p className="mt-2 text-xs text-destructive">{error}</p>}

      {codes === null ? (
        <div className="grid min-h-24 place-items-center">
          <Spinner className="size-6 text-muted-foreground" />
        </div>
      ) : codes.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">هنوز لینک رفرالی نساختی.</p>
      ) : (
        <>
          {totals && (
            <p className="mt-4 text-xs leading-5 text-muted-foreground tabular-nums">
              {fa(codes.length)} لینک · {fa(totals.active)} فعال · {fa(totals.used)} سفره با لینک‌ها ساخته شده · {fa(totals.remaining)} جای باقی‌مونده
            </p>
          )}
          <div className="mt-3 space-y-3">
            {codes.map((code) => (
              <CodeRow key={code.id} code={code} onChanged={setCodes} />
            ))}
          </div>
        </>
      )}
    </SectionCard>
  )
}
