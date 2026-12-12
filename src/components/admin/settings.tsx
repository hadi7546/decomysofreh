"use client"

import { useState, type ComponentType } from "react"
import { AudioLines, Layers, Palette, Paperclip, SlidersHorizontal } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { fa } from "@/lib/format"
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
            "absolute top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-white shadow transition-all duration-200",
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

export function SettingsPage({ fileUploadEnabled, audioEnabled, carpetThemeEnabled, maxSofrehs, sofrehCount }: { fileUploadEnabled: boolean; audioEnabled: boolean; carpetThemeEnabled: boolean; maxSofrehs: number; sofrehCount: number }) {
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
      <p className="px-1 text-xs leading-5 text-muted-foreground">
        خاموش کردن هر قابلیت، چیدنی‌های قبلی رو پاک نمی‌کنه؛ فقط جلوی ثبت موردهای تازه رو می‌گیره.
      </p>
    </div>
  )
}
