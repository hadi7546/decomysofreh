"use client"
import { useRef, useState } from "react"
import { useVisiblePoll } from "./use-visible-poll"
import { ItemArt } from "./item-art"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { fa } from "@/lib/format"
import { ITEMS, type ItemKind } from "@/lib/catalog"
import { SectionCard } from "@/components/admin/primitives"

export type PurchaseClaim = { id: string; name?: string; email: string; note?: string; amount?: number; kind?: string; sofrehName?: string; status: string; createdAt: number; decidedAt?: number }
const CLAIM_STATUS: Record<string, string> = { pending: "منتظر بررسی", approved: "تأییدشده", rejected: "ردشده" }

// Purchase claims (ثبت خرید) with approve/reject. Shown both in
// «پولی‌ها» and at the top of «سفارش‌ها», so deciding a claim never
// needs a trip to another section. Approving creates exactly one
// gift link server-side; the buyer sees it on /contact.
export function PurchaseClaimsCard() {
  const [list, setList] = useState<PurchaseClaim[] | null>(null)
  const [busyId, setBusyId] = useState("")
  const [loadError, setLoadError] = useState(false)
  const [showDecided, setShowDecided] = useState(false)
  const latest = useRef(0)

  async function load(signal?: AbortSignal) {
    const id = ++latest.current
    const res = await fetch("/api/admin/payment-claims", { signal }).catch(() => null)
    const d = await res?.json().catch(() => null)
    if (signal?.aborted || latest.current !== id) return
    setLoadError(!res?.ok || !d)
    if (res?.ok && d) setList(d.claims ?? [])
  }
  useVisiblePoll(load, 5000, true, "payment-claims")

  async function onAction(id: string, action: "approve" | "reject") {
    if (!window.confirm(action === "approve" ? "خرید تأیید و لینک هدیه ساخته شود؟" : "درخواست رد شود؟")) return
    setBusyId(id)
    const res = await fetch("/api/admin/payment-claims", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action }) }).catch(() => null)
    setBusyId("")
    if (!res?.ok) return window.alert("تغییر وضعیت درخواست انجام نشد.")
    load()
  }

  const pending = (list ?? []).filter((c) => c.status === "pending")
  const rows = showDecided ? (list ?? []) : pending
  return (
    <SectionCard
      title="ثبت خریدها"
      description={list ? `${fa(pending.length)} خرید منتظر بررسیه. تأیید کنی لینک چیدن همون چیدنی برای خریدار تو صفحه تماس میاد.` : "خریدهایی که از صفحه تماس ثبت شدن."}
      action={list && list.length > pending.length ? <Button size="sm" variant="outline" onClick={() => setShowDecided(!showDecided)}>{showDecided ? "فقط منتظرها" : "نمایش همه"}</Button> : undefined}
    >
      {loadError && <p role="alert" className="pb-2 text-sm text-destructive">ثبت خریدها به‌روز نشد. تا چند ثانیه دیگر دوباره تلاش می‌شود.</p>}
      {list == null ? <Spinner /> : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{showDecided ? "هنوز خریدی ثبت نشده." : "خرید منتظر بررسی نیست."}</p>
      ) : (
        <div className="divide-y">
          {rows.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              {c.kind && <ItemArt kind={c.kind as ItemKind} className="size-11 shrink-0" />}
              <span className="min-w-52 flex-1">
                <span className="block font-bold">{c.name || "بی‌نام"} · {c.kind ? (ITEMS[c.kind as ItemKind] ?? c.kind) : "چیدنی خاص"}{c.amount ? ` · ${fa(c.amount)} تومان` : ""}</span>
                <span className="block text-xs text-muted-foreground" dir="ltr">{c.email}</span>
                {c.sofrehName && <span className="block text-xs text-muted-foreground">سفره: {c.sofrehName}</span>}
                {c.note && <span className="block whitespace-pre-wrap text-xs leading-6 text-muted-foreground">{c.note}</span>}
                <span className="block text-xs text-muted-foreground">{new Date(c.createdAt).toLocaleString("fa-IR")}</span>
              </span>
              <span className="flex basis-full items-center justify-end gap-2 sm:basis-auto">
                <Badge variant={c.status === "pending" ? "default" : c.status === "approved" ? "success" : "outline"}>{CLAIM_STATUS[c.status] ?? c.status}</Badge>
                {c.status === "pending" && (
                  <span className="flex gap-1">
                    <Button size="sm" disabled={busyId === c.id} onClick={() => onAction(c.id, "approve")}>تأیید</Button>
                    <Button size="sm" variant="ghost" disabled={busyId === c.id} onClick={() => onAction(c.id, "reject")}>رد</Button>
                  </span>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  )
}
