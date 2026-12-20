"use client"
import { useEffect, useState } from "react"
import { Gift } from "lucide-react"
import { ItemArt } from "@/components/art/items"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { ITEMS, type ItemKind } from "@/lib/catalog"
import { fa } from "@/lib/format"

type GiftKind = ItemKind | "snow" | "cat"
type Info = { title: string; total: number; claimed: number; remaining: number; closed: boolean; mine?: { kind: GiftKind; giftLink: string }; kind?: GiftKind; giftLink?: string }

export function GroupGift({ code }: { code: string }) {
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    fetch("/api/group-gift/" + encodeURIComponent(code))
      .then(async (r) => { const d = await r.json().catch(() => null); if (!r.ok) setError(d?.error ?? "این هدیه گروهی پیدا نشد."); else setInfo(d) })
      .catch(() => setError("اینترنت قطع شد، دوباره امتحان کن."))
  }, [code])
  async function claim() {
    setBusy(true); setError("")
    const r = await fetch("/api/group-gift/" + encodeURIComponent(code) + "/claim", { method: "POST" }).catch(() => null)
    const d = await r?.json().catch(() => null)
    setBusy(false)
    if (!r?.ok || !d?.giftLink) return setError(d?.error ?? "نشد، دوباره امتحان کن.")
    setInfo(d)
  }
  const mine = info?.mine ?? (info?.kind && info?.giftLink ? { kind: info.kind, giftLink: info.giftLink } : null)
  return <div className="mx-auto w-full max-w-md rounded-3xl border bg-card p-6 text-center">
    {!info && !error ? <div className="flex justify-center py-10"><Spinner /></div> : mine ? <>
      {mine.kind === "snow" || mine.kind === "cat" ? <div className="text-8xl" aria-hidden>{mine.kind === "cat" ? "🐱" : "❄️"}</div> : <ItemArt kind={mine.kind as ItemKind} className="item-shadow mx-auto w-28" />}
      <h1 className="mt-4 text-2xl font-extrabold">{mine.kind === "snow" ? "برف روی سفره گیرت اومد! ❄️" : mine.kind === "cat" ? "گربهٔ پشمالو گیرت اومد! 🐱" : <>یه {ITEMS[mine.kind as ItemKind]} گیرت اومد! 🎁</>}</h1>
      <p className="mt-2 text-[15px] leading-7 text-muted-foreground">{mine.kind === "snow" || mine.kind === "cat" ? "لینک هدیه‌ت آماده‌ست. بازش کن و روی سفره خودت روشنش کن." : "لینک هدیه‌ت آماده‌ست. بازش کن و روی هر سفره‌ای که دوست داری بچینش."}</p>
      <Button size="xl" className="mt-5 w-full" onClick={() => { location.href = mine.giftLink }}>لینک گیفتم رو باز کن</Button>
      <input readOnly dir="ltr" value={(typeof window === "undefined" ? "" : window.location.origin) + mine.giftLink} onFocus={(e) => e.currentTarget.select()} className="mt-3 w-full rounded-lg border bg-background px-2 py-1.5 text-left font-mono text-xs" />
    </> : <>
      <Gift className="mx-auto size-14 text-gold" />
      <h1 className="mt-4 text-2xl font-extrabold">{info?.title || "هدیه گروهی"}</h1>
      {info && <p className="mt-2 text-[15px] leading-7 text-muted-foreground">
        {info.closed ? "این هدیه گروهی بسته شده." : info.remaining > 0 ? <>از {fa(info.total)} تا هدیه، {fa(info.remaining)} تاش مونده. دکمه رو بزن تا یکی شانسی گیرت بیاد.</> : "ظرفیت این هدیه گروهی تموم شده."}
      </p>}
      {error && <p role="alert" className="mt-3 text-sm font-bold text-destructive">{error}</p>}
      {info && !info.closed && info.remaining > 0 && <Button size="xl" className="mt-5 w-full" loading={busy} disabled={busy} onClick={claim}>هدیه‌م رو بگیرم</Button>}
      <p className="mt-3 text-xs text-muted-foreground">هر نفر فقط یه هدیه می‌گیره.</p>
    </>}
  </div>
}
