"use client"

import { useEffect, useState } from "react"

import { ItemArt } from "@/components/art/items"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { ITEMS, type ItemKind } from "@/lib/catalog"
import { parseSofrehId } from "@/lib/find"

type GiftInfo = { kind: ItemKind; status: "open" | "used" | "revoked" | "expired"; sofrehId?: string; sofrehName?: string; expiresAt?: number }

export function GiftLink({ token }: { token: string }) {
  const [info, setInfo] = useState<GiftInfo | null>(null)
  const [error, setError] = useState("")
  const [value, setValue] = useState("")
  const [busy, setBusy] = useState(false)
  const [pickError, setPickError] = useState("")

  useEffect(() => {
    fetch("/api/gift/" + encodeURIComponent(token))
      .then(async (res) => {
        const d = await res.json().catch(() => null)
        if (!res.ok || !d?.kind) return setError(d?.error ?? "این لینک هدیه معتبر نیست.")
        setInfo(d as GiftInfo)
      })
      .catch(() => setError("اینترنت قطع شد، دوباره امتحان کن."))
  }, [token])

  async function go(e: React.FormEvent) {
    e.preventDefault()
    setPickError("")
    const text = value.trim()
    if (!text) return
    setBusy(true)
    let id = /\/s\//.test(text) || /^[A-Za-z0-9_-]{12,}$/.test(text) ? parseSofrehId(text) : null
    if (!id) {
      const u = text.toLowerCase().replace(/^@/, "")
      const res = await fetch("/api/owner/by-username?username=" + encodeURIComponent(u)).catch(() => null)
      const d = await res?.json().catch(() => null)
      if (!res?.ok || !d?.id) {
        setBusy(false)
        return setPickError("این سفره پیدا نشد. لینک سفره یا نام کاربریش رو بزن.")
      }
      id = d.id
    }
    const meta = await fetch("/api/sofreh/" + encodeURIComponent(id!) + "/meta").catch(() => null)
    if (!meta?.ok) {
      setBusy(false)
      return setPickError("این سفره پیدا نشد. لینک سفره رو دوباره چک کن.")
    }
    location.href = "/s/" + id + "?gift=" + encodeURIComponent(token)
  }

  const name = info ? ITEMS[info.kind] ?? info.kind : ""
  return (
    <div className="mx-auto w-full max-w-md rounded-3xl border bg-card p-6 text-center">
      {!info && !error ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : error ? (
        <p role="alert" className="py-8 text-lg font-bold">{error}</p>
      ) : info && info.status !== "open" ? (
        <>
          <ItemArt kind={info.kind} className="item-shadow mx-auto w-24 opacity-60" />
          <h1 className="mt-4 text-2xl font-extrabold">{info.status === "used" ? "این هدیه قبلاً چیده شده" : info.status === "expired" ? "مهلت این لینک هدیه تموم شده" : "این لینک هدیه لغو شده"}</h1>
          <p className="mt-2 text-[15px] leading-7 text-muted-foreground">
            {info.status === "used" ? "هر لینک هدیه فقط یه بار کار می‌کنه." : info.status === "expired" ? "مهلت این لینک تموم شده." : "اگه فکر می‌کنی اشتباه شده، از کسی که لینک رو برات فرستاده بپرس."}
          </p>
        </>
      ) : info ? (
        <>
          <ItemArt kind={info.kind} className="item-shadow mx-auto w-28" />
          <h1 className="mt-4 text-2xl font-extrabold">یه {name} هدیه گرفتی! 🎁</h1>
          <p className="mt-2 text-[15px] leading-7 text-muted-foreground">
            {info.sofrehId
              ? <>این {name} هدیه‌ست و لازم نیست براش پولی بدی. روی سفره‌ی {info.sofrehName || "یلدا"} چیده می‌شه؛ نامه‌ت رو هم همون‌جا می‌نویسی.</>
              : <>این {name} هدیه‌ست و لازم نیست براش پولی بدی. لینک یا نام کاربری سفره‌ای که دوست داری روش بذاری رو بنویس.</>}
          </p>
          {info.sofrehId ? (
            <Button size="xl" className="mt-5 w-full" onClick={() => { location.href = "/s/" + info.sofrehId + "?gift=" + encodeURIComponent(token) }}>برو بچینش</Button>
          ) : null}
          {!info.sofrehId && (<form onSubmit={go} className="mt-5 space-y-3 text-right">
            <Label htmlFor="gift-sofreh">لینک یا نام کاربری سفره</Label>
            <Input id="gift-sofreh" dir="ltr" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="https://decomysofreh.ir/s/… یا @username" value={value} onChange={(e) => setValue(e.target.value)} className="h-12 text-left" />
            {pickError && <p role="alert" className="text-sm text-destructive">{pickError}</p>}
            <Button type="submit" size="xl" className="w-full" loading={busy} disabled={!value.trim() || busy}>برو بچینش</Button>
          </form>)}
          <p className="mt-3 text-xs text-muted-foreground">این لینک فقط یه بار کار می‌کنه.</p>
        </>
      ) : null}
    </div>
  )
}
