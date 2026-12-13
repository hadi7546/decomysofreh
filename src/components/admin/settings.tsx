"use client"

import { useState, type ComponentType } from "react"
import { AudioLines, Ban, Layers, Palette, Paperclip, SlidersHorizontal, Type } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { fa } from "@/lib/format"
import { cn } from "@/lib/utils"
import { SectionCard } from "@/components/admin/primitives"
import { SITE_FONTS, isSiteFontKey, type SiteFontKey } from "@/lib/site-fonts"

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

function BlockedReferrersRow({ initial }: { initial: string }) {
  const [saved, setSaved] = useState(initial)
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const dirty = draft !== saved

  async function save() {
    if (!dirty) return
    setBusy(true)
    setJustSaved(false)
    const res = await fetch("/api/admin/blocked-referrers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hosts: draft }) }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (res?.ok && data?.ok) {
      setSaved(data.blockedReferrers)
      setDraft(data.blockedReferrers)
      setJustSaved(true)
    }
  }

  return (
    <div className="flex items-start gap-3.5 py-4 first:pt-0 last:pb-0 sm:gap-4">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-gold/35 bg-gold/10 text-gold">
        <Ban className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">سایت‌های مسدود برای ساخت سفره</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">هر دامنه تو یه خط. بازدیدکننده‌ای که از این سایت‌ها بیاد نمی‌تونه سفره بسازه.</p>
        <div className="mt-2.5 flex items-start gap-2">
          <Textarea
            dir="ltr"
            rows={3}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value)
              setJustSaved(false)
            }}
            placeholder={"example.com"}
            aria-label="سایت‌های مسدود برای ساخت سفره"
            className="max-w-sm text-left tabular-nums"
          />
          <Button size="sm" disabled={!dirty || busy} loading={busy} onClick={save}>
            {justSaved && !dirty ? "ذخیره شد" : "ذخیره"}
          </Button>
        </div>
      </div>
    </div>
  )
}

function FontSection({ initial }: { initial: string }) {
  const [active, setActive] = useState<SiteFontKey>(isSiteFontKey(initial) ? initial : "vazirmatn")
  const [busy, setBusy] = useState<SiteFontKey | null>(null)

  async function choose(key: SiteFontKey) {
    if (key === active || busy) return
    const prev = active
    setActive(key)
    setBusy(key)
    const res = await fetch("/api/admin/site-font", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ font: key }) }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(null)
    if (!res?.ok || !data?.ok) setActive(prev)
    else if (isSiteFontKey(data.siteFont)) {
      setActive(data.siteFont)
      if (data.siteFont === "vazirmatn") delete document.documentElement.dataset.font
      else document.documentElement.dataset.font = data.siteFont
      try {
        localStorage.setItem("site-font", data.siteFont)
      } catch {}
    }
  }

  return (
    <SectionCard title="فونت سایت" description="فونت همه‌ی صفحه‌ها عوض می‌شه. همه‌ی این فونت‌ها آزادن و روی سرور خودمونن." action={<Type className="size-5 text-muted-foreground" />}>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="فونت سایت">
        {SITE_FONTS.map((f) => {
          const selected = active === f.key
          return (
            <button
              key={f.key}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={busy !== null}
              onClick={() => choose(f.key)}
              className={cn(
                "cursor-pointer rounded-xl border p-3.5 text-start transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-wait",
                selected ? "border-gold/60 bg-gold/10" : "hover:bg-muted/50",
              )}
            >
              <span className="flex items-center gap-2">
                <span className="text-sm font-bold">{f.name}</span>
                {selected && <Badge variant="success">{busy === f.key ? "در حال ذخیره" : "فعال"}</Badge>}
                <span className="ms-auto text-[11px] text-muted-foreground">{f.note}</span>
              </span>
              <span className="mt-2 block text-lg leading-8" style={{ fontFamily: f.family }}>
                سفره‌مو بچین، شب یلدا ۱۴۰۵
              </span>
              <span className="block text-sm leading-6 text-muted-foreground" style={{ fontFamily: f.family }}>
                انار و هندونه و فال حافظ، پیام‌ها غروب یلدا باز می‌شن.
              </span>
            </button>
          )
        })}
      </div>
    </SectionCard>
  )
}

export function SettingsPage({ fileUploadEnabled, audioEnabled, carpetThemeEnabled, maxSofrehs, sofrehCount, blockedReferrers, siteFont }: { fileUploadEnabled: boolean; audioEnabled: boolean; carpetThemeEnabled: boolean; maxSofrehs: number; sofrehCount: number; blockedReferrers: string; siteFont: string }) {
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
      <FontSection initial={siteFont} />
      <p className="px-1 text-xs leading-5 text-muted-foreground">
        خاموش کردن هر قابلیت، چیدنی‌های قبلی رو پاک نمی‌کنه؛ فقط جلوی ثبت موردهای تازه رو می‌گیره.
      </p>
    </div>
  )
}
