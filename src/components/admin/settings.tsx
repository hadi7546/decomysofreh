"use client"

import { useEffect, useState, type ComponentType } from "react"
import { AudioLines, Ban, Gem, Gauge, Layers, Palette, Paperclip, Plus, SlidersHorizontal, Trash2 } from "lucide-react"

import type { CapacityStats } from "@/lib/backend"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { fa } from "@/lib/format"
import { ITEMS, type ItemKind } from "@/lib/catalog"
import { cn } from "@/lib/utils"
import { SectionCard } from "@/components/admin/primitives"

function SettingRow({
  icon: Icon,
  title,
  description,
  enabled,
  busy,
  onToggle,
}: {
  icon: ComponentType<{ className?: string }>
  title: string
  description: string
  enabled: boolean
  busy: boolean
  onToggle: () => void
}) {
  return (
    <div className="flex items-center gap-3.5 py-4 first:pt-0 last:pb-0 sm:gap-4">
      <span
        className={cn(
          "grid size-11 shrink-0 place-items-center rounded-xl border transition-colors",
          enabled ? "border-gold/35 bg-gold/10 text-gold" : "bg-muted/40 text-muted-foreground",
        )}
      >
        <Icon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-bold">{title}</p>
          <Badge variant={enabled ? "success" : "outline"}>{enabled ? "فعال" : "غیرفعال"}</Badge>
        </div>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={title}
        disabled={busy}
        onClick={onToggle}
        className={cn(
          "relative h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
          enabled ? "border-gold/50 bg-gold" : "border-input bg-muted",
        )}
      >
        <span
          className={cn(
            "absolute top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-background shadow transition-all duration-200",
            enabled ? "start-[calc(100%-1.375rem)]" : "start-0.5",
          )}
        >
          {busy && <Spinner className="size-3 text-neutral-700" />}
        </span>
      </button>
    </div>
  )
}

function CapRow({ initialMax, initialCount }: { initialMax: number; initialCount: number }) {
  const [max, setMax] = useState(initialMax)
  const [count, setCount] = useState(initialCount)
  const [draft, setDraft] = useState(String(initialMax))
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const parsed = draft.trim() === "" ? 0 : Number(draft)
  const valid = Number.isInteger(parsed) && parsed >= 0 && parsed <= 1_000_000
  const dirty = valid && parsed !== max

  async function save() {
    if (!dirty) return
    setBusy(true)
    setSaved(false)
    const res = await fetch("/api/admin/max-sofrehs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ max: parsed }) }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (res?.ok && data?.ok) {
      setMax(data.max)
      setCount(data.count)
      setDraft(String(data.max))
      setSaved(true)
    }
  }

  const full = max > 0 && count >= max
  return (
    <div className="flex items-center gap-3.5 py-4 first:pt-0 last:pb-0 sm:gap-4">
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl border transition-colors", full ? "border-destructive/40 bg-destructive/10 text-destructive" : "border-gold/35 bg-gold/10 text-gold")}>
        <Layers className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-bold">سقف تعداد سفره‌ها</p>
          <Badge variant={full ? "destructive" : "outline"}>{max > 0 ? fa(count) + " از " + fa(max) : fa(count) + " سفره · بدون سقف"}</Badge>
        </div>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">وقتی به سقف برسه، سفره‌ی تازه ساخته نمی‌شه. صفر یعنی بدون محدودیت.</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          max={1_000_000}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            setSaved(false)
          }}
          aria-label="سقف تعداد سفره‌ها"
          className="h-9 w-24 text-center tabular-nums"
        />
        <Button size="sm" disabled={!dirty || busy} loading={busy} onClick={save}>
          {saved && !dirty ? "ذخیره شد" : "ذخیره"}
        </Button>
      </div>
    </div>
  )
}

function CapacityRow({ initial }: { initial: CapacityStats }) {
  const [stats, setStats] = useState(initial)
  const [hourlyDraft, setHourlyDraft] = useState(String(initial.hourlyCap))
  const [busy, setBusy] = useState(false)
  const [resetBusy, setResetBusy] = useState(false)
  const [resetDone, setResetDone] = useState(false)
  const [saved, setSaved] = useState(false)
  const hourly = hourlyDraft.trim() === "" ? 0 : Number(hourlyDraft)
  const valid = Number.isInteger(hourly) && hourly >= 0 && hourly <= 100_000
  const dirty = valid && hourly !== stats.hourlyCap

  async function save() {
    if (!dirty) return
    setBusy(true)
    setSaved(false)
    const res = await fetch("/api/admin/capacity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hourlyCap: hourly }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (res?.ok && data?.ok && data.capacity) {
      setStats(data.capacity)
      setHourlyDraft(String(data.capacity.hourlyCap))
      setSaved(true)
    }
  }

  async function resetHourly() {
    setResetBusy(true)
    setResetDone(false)
    const res = await fetch("/api/admin/capacity/reset", { method: "POST" }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setResetBusy(false)
    if (res?.ok && data?.ok && data.capacity) {
      setStats(data.capacity)
      setResetDone(true)
    }
  }

  return (
    <div className="flex items-start gap-3.5 py-4 first:pt-0 last:pb-0 sm:gap-4">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-gold/35 bg-gold/10 text-gold">
        <Gauge className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-bold">سقف ساعتی ساخت سفره</p>
          <Badge variant="outline">{stats.hourlyCap > 0 ? `ساعتی ${fa(stats.hourlyCap)} تا` : "بدون سقف ساعتی"}</Badge>
        </div>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
          فقط ساختن سفره محدود می‌شه؛ مهمون‌ها همیشه می‌تونن روی سفره‌ها بچینن. در هر ساعت حداکثر این تعداد سفره ساخته می‌شه و با گذشت زمان خودکار جا باز می‌شه. صفر یعنی بدون سقف ساعتی.
        </p>
        <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
          ساعت اخیر: {fa(stats.creationsLastHour)} سفره ساخته شده، {fa(stats.referralLastHour)} تاش از ارجاع. R تقریبی:{" "}
          <span className="font-bold text-foreground">{stats.r.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}</span> سفره‌ی ارجاعی به ازای هر سفره.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            سقف ساعتی
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              max={100_000}
              value={hourlyDraft}
              onChange={(e) => {
                setHourlyDraft(e.target.value)
                setSaved(false)
              }}
              aria-label="سقف ساعتی ساخت سفره"
              className="h-9 w-24 text-center tabular-nums"
            />
          </label>
          <Button size="sm" disabled={!dirty || busy} loading={busy} onClick={save}>
            {saved && !dirty ? "ذخیره شد" : "ذخیره"}
          </Button>
          <Button size="sm" variant="outline" disabled={resetBusy} loading={resetBusy} onClick={resetHourly}>
            {resetDone ? "ریست شد" : "ریست ساعتی"}
          </Button>
        </div>
      </div>
    </div>
  )
}

type BlockedEntry = { host: string; enabled: boolean }

function BlockedReferrersRow({ initial }: { initial: BlockedEntry[] }) {
  const [entries, setEntries] = useState<BlockedEntry[]>(initial)
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)

  async function save(next: BlockedEntry[]) {
    const prev = entries
    setEntries(next)
    setBusy(true)
    const res = await fetch("/api/admin/blocked-referrers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entries: next }) }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (res?.ok && data?.ok && Array.isArray(data.blockedReferrers)) setEntries(data.blockedReferrers)
    else setEntries(prev)
  }

  function add() {
    const host = draft.trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/?#]/)[0].replace(/^www\./, "")
    if (!host || entries.some((e) => e.host === host)) return
    setDraft("")
    save([...entries, { host, enabled: true }])
  }

  return (
    <div className="flex items-start gap-3.5 py-4 first:pt-0 last:pb-0 sm:gap-4">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-gold/35 bg-gold/10 text-gold">
        <Ban className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">سایت‌های مسدود برای ساخت سفره</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">بازدیدکننده‌ای که از سایت فعال بیاد نمی‌تونه سفره بسازه. خاموشش کنی تو لیست می‌مونه ولی دیگه مسدود نیست.</p>
        <div className="mt-2.5 max-w-md space-y-1.5">
          {entries.map((e) => (
            <div key={e.host} className="flex items-center gap-2.5 rounded-xl border px-3 py-2">
              <span dir="ltr" className={cn("min-w-0 flex-1 truncate text-left text-sm tabular-nums", !e.enabled && "text-muted-foreground line-through")}>{e.host}</span>
              <Badge variant={e.enabled ? "destructive" : "outline"}>{e.enabled ? "مسدود" : "آزاد"}</Badge>
              <button
                type="button"
                role="switch"
                aria-checked={e.enabled}
                aria-label={"مسدود کردن " + e.host}
                disabled={busy}
                onClick={() => save(entries.map((x) => (x.host === e.host ? { ...x, enabled: !x.enabled } : x)))}
                className={cn(
                  "relative h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
                  e.enabled ? "border-gold/50 bg-gold" : "border-input bg-muted",
                )}
              >
                <span className={cn("absolute top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-background shadow transition-all duration-200", e.enabled ? "start-[calc(100%-1.375rem)]" : "start-0.5")}>
                  {busy && <Spinner className="size-3 text-neutral-700" />}
                </span>
              </button>
              <button
                type="button"
                aria-label={"حذف " + e.host}
                disabled={busy}
                onClick={() => save(entries.filter((x) => x.host !== e.host))}
                className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-60"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
          {entries.length === 0 && <p className="text-xs text-muted-foreground">هیچ سایتی مسدود نیست.</p>}
          <div className="flex items-center gap-2 pt-1">
            <Input
              dir="ltr"
              value={draft}
              onChange={(ev) => setDraft(ev.target.value)}
              onKeyDown={(ev) => ev.key === "Enter" && add()}
              placeholder="example.com"
              aria-label="دامنه‌ی تازه برای مسدود کردن"
              className="h-9 max-w-56 text-left tabular-nums"
            />
            <Button size="sm" variant="outline" disabled={busy || !draft.trim()} onClick={add}>
              <Plus className="size-4" />
              اضافه کن
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}


type PaidOrder = { id: string; code: string; kind: string; amount: number; status: string; createdAt: number }

const PAID_STATUS: Record<string, string> = {
  pending: "در انتظار پرداخت",
  claimed: "گفته پرداخت کرده",
  verified: "تأییدشده",
  rejected: "ردشده",
  used: "چیده شده",
}

function PaidItemsCard({ initialEnabled }: { initialEnabled: boolean }) {
  const [enabled, setEnabled] = useState(initialEnabled)
  const [busyToggle, setBusyToggle] = useState(false)
  async function toggle() {
    const next = !enabled
    setEnabled(next); setBusyToggle(true)
    const res = await fetch("/api/admin/paid-items", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: next }) }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyToggle(false)
    if (!res?.ok || !data?.ok) setEnabled(!next); else setEnabled(data.enabled)
  }
  const [orders, setOrders] = useState<PaidOrder[] | null>(null)
  const [tokenSet, setTokenSet] = useState(false)

  async function load() {
    const res = await fetch("/api/admin/paid-orders").catch(() => null)
    const data = await res?.json().catch(() => null)
    if (res?.ok && Array.isArray(data?.orders)) {
      setOrders(data.orders)
      setTokenSet(!!data.darametTokenSet)
    } else setOrders([])
  }

  useEffect(() => {
    load()
  }, [])

  async function setStatus(id: string, status: string) {
    await fetch("/api/admin/paid-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    }).catch(() => null)
    load()
  }

  return (
    <SectionCard title="چیدنی‌های پولی" description="شکلات ۱۰ هزار، میوه کاج ۲۰ هزار، گلدون گل ۳۰ هزار تومان؛ پرداخت با دارمت. پیش‌فرض خاموشه.">
      <div className="mb-2 border-b pb-2">
        <SettingRow icon={Gem} title="چیدنی‌های خاص پولی" description="روشنش کنی مهمون‌ها تو انتخاب‌گر می‌بیننشون و با کد پرداخت دارمت می‌چینن. خاموش باشه اصلاً نشون داده نمی‌شن." enabled={enabled} busy={busyToggle} onToggle={toggle} />
      </div>
      {!tokenSet && (
        <p className="mb-3 rounded-xl border bg-muted/40 p-3 text-xs leading-5 text-muted-foreground">
          توکن API دارمت هنوز روی سرور نیست؛ مهمون بعد پرداخت خودش «پرداخت کردم» می‌زنه و سفارش اینجا برای تطبیق میاد. توکن رو بدی، تأیید خودکار می‌شه.
        </p>
      )}
      {orders == null ? (
        <Spinner />
      ) : orders.length === 0 ? (
        <p className="text-sm text-muted-foreground">هنوز سفارشی نیست.</p>
      ) : (
        <div className="divide-y">
          {orders.map((o) => (
            <div key={o.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
              <span dir="ltr" className="font-mono font-bold">{o.code}</span>
              <span>{ITEMS[o.kind as ItemKind] ?? o.kind}</span>
              <span className="text-muted-foreground">{fa(o.amount)} تومان</span>
              <Badge variant={o.status === "claimed" ? "default" : "outline"}>{PAID_STATUS[o.status] ?? o.status}</Badge>
              <span className="ms-auto flex gap-1">
                <Button size="sm" variant="outline" onClick={() => setStatus(o.id, "verified")}>تأیید</Button>
                <Button size="sm" variant="ghost" onClick={() => setStatus(o.id, "rejected")}>رد</Button>
              </span>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  )
}

export function SettingsPage({ fileUploadEnabled, audioEnabled, carpetThemeEnabled, paidItemsEnabled, maxSofrehs, sofrehCount, capacity, blockedReferrers }: { fileUploadEnabled: boolean; audioEnabled: boolean; carpetThemeEnabled: boolean; paidItemsEnabled: boolean; maxSofrehs: number; sofrehCount: number; capacity: CapacityStats; blockedReferrers: BlockedEntry[] }) {
  const [fileUpload, setFileUpload] = useState(fileUploadEnabled)
  const [busyFile, setBusyFile] = useState(false)
  const [audio, setAudio] = useState(audioEnabled)
  const [busyAudio, setBusyAudio] = useState(false)
  const [carpetTheme, setCarpetTheme] = useState(carpetThemeEnabled)
  const [busyTheme, setBusyTheme] = useState(false)

  async function toggleFileUpload() {
    // Optimistic: switch flips instantly, rolls back on failure. No
    // router.refresh() — local state is already the truth.
    const next = !fileUpload
    setFileUpload(next)
    setBusyFile(true)
    const res = await fetch("/api/admin/file-upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: next }) }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyFile(false)
    if (!res?.ok || !data?.ok) setFileUpload(!next)
    else setFileUpload(data.enabled)
  }

  async function toggleAudio() {
    // Optimistic: switch flips instantly, rolls back on failure. No
    // router.refresh() — local state is already the truth.
    const next = !audio
    setAudio(next)
    setBusyAudio(true)
    const res = await fetch("/api/admin/audio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: next }) }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyAudio(false)
    if (!res?.ok || !data?.ok) setAudio(!next)
    else setAudio(data.enabled)
  }

  async function toggleCarpetTheme() {
    // Optimistic: switch flips instantly, rolls back on failure. No
    // router.refresh() — local state is already the truth.
    const next = !carpetTheme
    setCarpetTheme(next)
    setBusyTheme(true)
    const res = await fetch("/api/admin/carpet-theme", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: next }) }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyTheme(false)
    if (!res?.ok || !data?.ok) setCarpetTheme(!next)
    else setCarpetTheme(data.enabled)
  }

  return (
    <div className="max-w-3xl space-y-4">
      <SectionCard
        title="قابلیت‌های سفره"
        description="این کلیدها بلافاصله روی همه‌ی سفره‌ها اعمال می‌شن."
        action={<SlidersHorizontal className="size-5 text-muted-foreground" />}
      >
        <div className="divide-y">
          <SettingRow
            icon={Paperclip}
            title="ضمیمه کردن فایل روی سفره"
            description="مهمون‌ها موقع چیدن، روی سفره‌ی خودت فایل ضمیمه کنن."
            enabled={fileUpload}
            busy={busyFile}
            onToggle={toggleFileUpload}
          />
          <SettingRow
            icon={AudioLines}
            title="ضبط پیام صوتی روی سفره"
            description="مهمون‌ها موقع چیدن، کنار هدیه‌شون یه پیام صوتی بذارن."
            enabled={audio}
            busy={busyAudio}
            onToggle={toggleAudio}
          />
          <CapRow initialMax={maxSofrehs} initialCount={sofrehCount} />
          <CapacityRow initial={capacity} />
          <BlockedReferrersRow initial={blockedReferrers} />
          <SettingRow
            icon={Palette}
            title="پس‌زمینهٔ هماهنگ با فرش"
            description="پس‌زمینهٔ صفحهٔ مهمون و صاحب سفره با رنگ فرش هر سفره هماهنگ بشه. پیش‌فرض خاموشه و پس‌زمینه ثابت می‌مونه."
            enabled={carpetTheme}
            busy={busyTheme}
            onToggle={toggleCarpetTheme}
          />
        </div>
      </SectionCard>
      <PaidItemsCard initialEnabled={paidItemsEnabled} />
      <p className="px-1 text-xs leading-5 text-muted-foreground">
        خاموش کردن هر قابلیت، چیدنی‌های قبلی رو پاک نمی‌کنه؛ فقط جلوی ثبت موردهای تازه رو می‌گیره.
      </p>
    </div>
  )
}
