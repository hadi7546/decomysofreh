import { AtSignIcon, EyeOffIcon, ImageUpIcon, PencilIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { toastManager } from "@/components/ui/toast"
import { CARPETS, designImage, type CarpetKey, type Sofreh } from "@/lib/catalog"
import { cn } from "@/lib/utils"

export function RenameSofreh({ id, initial, onRenamed }: { id: string; initial: string; onRenamed: (name: string) => void }) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const next = name.trim()
    if (!next || next === initial || busy) return
    setBusy(true)
    const res = await fetch("/api/sofreh/" + id + "/owner/rename", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: next }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !data?.ok) return toastManager.add({ title: data?.error ?? "اسم عوض نشد، دوباره امتحان کن.", type: "error" })
    setName(data.name)
    onRenamed(data.name)
    toastManager.add({ title: "اسم سفره عوض شد.", type: "success" })
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-3.5 rounded-2xl border bg-card p-4">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl border bg-muted/40 text-muted-foreground">
        <PencilIcon className="size-5" />
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <Label htmlFor="rename-sofreh" className="text-sm font-bold">اسم سفره</Label>
        <Input
          id="rename-sofreh"
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          className="h-10 text-base"
        />
      </div>
      <Button type="submit" size="lg" loading={busy} disabled={!name.trim() || name.trim() === initial}>
        ثبت
      </Button>
    </form>
  )
}

export function UsernameClaim({ id, initial, prompt = false, bare = false }: { id: string; initial: string | null; prompt?: boolean; bare?: boolean }) {
  const [username, setUsername] = useState(initial ?? "")
  const [state, setState] = useState<"idle"|"checking"|"available"|"taken"|"invalid">("idle")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (initial) return
    const u = username.trim().toLowerCase().replace(/^@/, "")
    if (!u) { setState("idle"); return }
    if (!/^[a-z0-9][a-z0-9_.-]{4,29}$/.test(u)) { setState("invalid"); return }
    setState("checking")
    const t = setTimeout(async () => {
      const res = await fetch("/api/username/check?username=" + encodeURIComponent(u)).catch(() => null)
      const d = await res?.json().catch(() => null)
      setState(d?.available ? "available" : d?.valid ? "taken" : "invalid")
    }, 350)
    return () => clearTimeout(t)
  }, [username, initial])
  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (initial || state !== "available") return
    setBusy(true)
    const res = await fetch("/api/sofreh/" + id + "/owner/username", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: username.trim().toLowerCase().replace(/^@/, "") }) }).catch(() => null)
    const d = await res?.json().catch(() => null); setBusy(false)
    if (!res?.ok) return toastManager.add({ title: d?.error ?? "ثبت نشد، دوباره امتحان کن.", type: "error" })
    setUsername(d.username); toastManager.add({ title: "نام کاربری‌ات ثبت شد.", type: "success" }); location.reload()
  }
  return (
    <form onSubmit={submit} className={bare ? "space-y-3" : "flex items-center gap-3.5 rounded-2xl border bg-card p-4" + (prompt ? " border-gold/60 shadow-[0_0_35px_-14px_var(--gold)]" : "")}>
      <div className="min-w-0 flex-1 space-y-1.5">
        <Label htmlFor="owner-username" className="text-sm font-bold">{bare ? "نام کاربری" : prompt ? "یه نام کاربری برای خودت انتخاب کن" : "نام کاربری"}</Label>
        <Input id="owner-username" dir="ltr" autoCapitalize="none" spellCheck={false} autoFocus={bare} minLength={5} maxLength={30} disabled={!!initial} value={username} onChange={(e)=>setUsername(e.target.value)} placeholder="tara_2026" className={(bare ? "h-11" : "h-10") + " text-left text-base"} />
        <p className={"text-xs " + (state==="available" ? "text-green-600" : state==="taken"||state==="invalid" ? "text-destructive" : "text-muted-foreground")}>{initial ? "با همین نام کاربری و رمزت وارد می‌شی." : state==="checking" ? "دارم چک می‌کنم…" : state==="available" ? "این نام کاربری آزاده ✓" : state==="taken" ? "این نام کاربری گرفته شده." : state==="invalid" ? "۵ تا ۳۰ حرف انگلیسی، عدد، نقطه، خط تیره یا آندرلاین." : bare ? "۵ تا ۳۰ حرف انگلیسی، عدد، نقطه، خط تیره یا آندرلاین." : prompt ? "هنوز نام کاربری نداری؛ خودت انتخابش کن تا بعداً با نام کاربری و رمزت وارد بشی." : "خودت انتخابش کن؛ بعداً با نام کاربری و رمزت وارد می‌شی."}</p>
      </div>
      {!initial && <Button type="submit" size={bare ? "xl" : "lg"} className={bare ? "w-full" : undefined} loading={busy} disabled={state !== "available"}>ثبت نام کاربری</Button>}
    </form>
  )
}

export function HideNamesToggle({ id, initial, onChanged }: { id: string; initial: boolean; onChanged?: (hideNames: boolean) => void }) {
  const [hideNames, setHideNames] = useState(initial)
  const [busy, setBusy] = useState(false)

  async function toggle() {
    const next = !hideNames
    setHideNames(next)
    setBusy(true)
    const res = await fetch("/api/sofreh/" + id + "/owner/hide-names", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hideNames: next }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !data?.ok) {
      setHideNames(!next)
      return toastManager.add({ title: "ثبت نشد، دوباره امتحان کن.", type: "error" })
    }
    setHideNames(data.hideNames)
    onChanged?.(data.hideNames)
  }

  return (
    <div className="flex items-center gap-3.5 rounded-2xl border bg-card p-4">
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl border transition-colors", hideNames ? "border-gold/35 bg-gold/10 text-gold" : "bg-muted/40 text-muted-foreground")}>
        <EyeOffIcon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">پنهان کردن اسم‌ها</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">اسم مهمون‌ها روی سفره دیده نمی‌شه. خودت همچنان اسم‌ها رو می‌بینی.</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={hideNames}
        aria-label="پنهان کردن اسم‌ها"
        disabled={busy}
        onClick={toggle}
        className={cn(
          "relative h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
          hideNames ? "border-gold/50 bg-gold" : "border-input bg-muted",
        )}
      >
        <span className={cn("absolute top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-white shadow transition-all duration-200", hideNames ? "start-[calc(100%-1.375rem)]" : "start-0.5")}>
          {busy && <Spinner className="size-3 text-neutral-700" />}
        </span>
      </button>
    </div>
  )
}

export function DesignEditor({ id, initial, onChanged }: { id: string; initial: Sofreh["design"]; onChanged: (design: Sofreh["design"], image: string | null) => void }) {
  const [design, setDesign] = useState<Sofreh["design"]>(initial)
  const [busy, setBusy] = useState(false)

  async function apply(form: FormData, next: Sofreh["design"]) {
    if (busy) return
    setBusy(true)
    const res = await fetch("/api/sofreh/" + id + "/owner/design", { method: "POST", body: form }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !data?.ok) return toastManager.add({ title: data?.error ?? "طرح عوض نشد، دوباره امتحان کن.", type: "error" })
    setDesign(data.design)
    onChanged(data.design, data.image ?? null)
    toastManager.add({ title: "طرح سفره عوض شد.", type: "success" })
  }

  function pick(key: CarpetKey) {
    if (key === design) return
    const form = new FormData()
    form.set("design", key)
    void apply(form, key)
  }

  function pickPhoto(file: File | undefined) {
    if (!file) return
    if (file.size > 2 * 1024 * 1024) return toastManager.add({ title: "عکس باید کمتر از ۲ مگابایت باشه.", type: "error" })
    const form = new FormData()
    form.set("design", "upload")
    form.set("image", file)
    void apply(form, "upload")
  }

  return (
    <div className="rounded-2xl border bg-card p-4">
      <p className="text-sm font-bold">ویرایش طرح سفره</p>
      <p className="mt-0.5 text-xs leading-5 text-muted-foreground">یه طرح فرش دیگه انتخاب کن یا عکس خودت رو بذار.</p>
      <div className="mt-3 grid grid-cols-4 gap-2">
        {(Object.keys(CARPETS) as CarpetKey[]).map((k) => (
          <button key={k} type="button" disabled={busy} onClick={() => pick(k)} aria-pressed={design === k} aria-label={CARPETS[k]} className="space-y-1 text-center outline-none disabled:opacity-60">
            <span className={cn("block aspect-[3/4] overflow-hidden rounded-lg border-2 bg-muted/40 transition", design === k ? "border-gold" : "border-transparent")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={designImage(k, 240)} width={240} height={320} alt="" className="block size-full object-cover" draggable={false} />
            </span>
            <span className={cn("block text-[11px]", design === k ? "font-bold text-foreground" : "text-muted-foreground")}>{CARPETS[k]}</span>
          </button>
        ))}
        <label className="space-y-1 text-center">
          <span className={cn("grid aspect-[3/4] w-full cursor-pointer place-items-center rounded-lg border-2 border-dashed transition", design === "upload" ? "border-gold text-gold" : "border-border text-muted-foreground")}>
            <ImageUpIcon className="size-6" />
          </span>
          <span className={cn("block text-[11px]", design === "upload" ? "font-bold text-foreground" : "text-muted-foreground")}>عکس خودم</span>
          <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={busy} onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = "" }} />
        </label>
      </div>
      {busy && <p className="mt-2 text-xs text-muted-foreground">دارم ثبت می‌کنم…</p>}
    </div>
  )
}

export function UsernameShareToggle({ id, username, initial, onChanged }: { id: string; username: string; initial: boolean; onChanged: (on: boolean) => void }) {
  const [on, setOn] = useState(initial)
  const [busy, setBusy] = useState(false)

  async function toggle() {
    const next = !on
    setOn(next)
    setBusy(true)
    const res = await fetch("/api/sofreh/" + id + "/owner/username-share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usernameShare: next }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !data?.ok) {
      setOn(!next)
      return toastManager.add({ title: "ثبت نشد، دوباره امتحان کن.", type: "error" })
    }
    setOn(data.usernameShare)
    onChanged(data.usernameShare)
  }

  return (
    <div className="flex items-center gap-3.5 rounded-2xl border bg-card p-4">
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl border transition-colors", on ? "border-gold/35 bg-gold/10 text-gold" : "bg-muted/40 text-muted-foreground")}>
        <AtSignIcon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">اشتراک با نام کاربری</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
          {on ? <>هرکی لینک <span dir="ltr" className="font-mono">decomysofreh.ir/@{username}</span> رو باز کنه به سفره‌ت می‌رسه.</> : "لینک نام کاربری خاموشه و به سفره‌ت نمی‌رسه."}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="اشتراک با نام کاربری"
        disabled={busy}
        onClick={toggle}
        className={cn(
          "relative h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
          on ? "border-gold/50 bg-gold" : "border-input bg-muted",
        )}
      >
        <span className={cn("absolute top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-white shadow transition-all duration-200", on ? "start-[calc(100%-1.375rem)]" : "start-0.5")}>
          {busy && <Spinner className="size-3 text-neutral-700" />}
        </span>
      </button>
    </div>
  )
}
