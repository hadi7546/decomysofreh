"use client"
import { useEffect, useState } from "react"
import { Gem, RefreshCw } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { fa } from "@/lib/format"
import { ITEMS, PAID_ITEMS, type ItemKind } from "@/lib/catalog"
import { SectionCard } from "@/components/admin/primitives"

type Order = { id: string; code: string; kind: string; amount: number; status: string; createdAt: number }
type Stats = { total: number; claimed: number; verified: number; used: number; rejected: number; revenue: number }
const STATUS: Record<string, string> = { pending: "در انتظار پرداخت", claimed: "گفته پرداخت کرده", verified: "تأییدشده", rejected: "ردشده", used: "چیده شده" }

export function PaidPage() {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [testEnabled, setTestEnabled] = useState<boolean | null>(null)
  const [orders, setOrders] = useState<Order[] | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [tokenSet, setTokenSet] = useState(false)
  const [busy, setBusy] = useState(false)
  const [busyTest, setBusyTest] = useState(false)
  async function load() {
    const res = await fetch("/api/admin/paid-orders").catch(() => null)
    const d = await res?.json().catch(() => null)
    if (res?.ok) { setOrders(d.orders ?? []); setEnabled(!!d.enabled); setTestEnabled(!!d.adminTestEnabled); setStats(d.stats ?? null); setTokenSet(!!d.darametTokenSet) }
    else setOrders([])
  }
  useEffect(() => { load() }, [])
  async function toggle() {
    if (enabled == null) return
    const next = !enabled; setEnabled(next); setBusy(true)
    const res = await fetch("/api/admin/paid-items", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: next }) }).catch(() => null)
    const d = await res?.json().catch(() => null); setBusy(false)
    if (!res?.ok || !d?.ok) setEnabled(!next); else setEnabled(d.enabled)
  }
  async function toggleTest() {
    if (testEnabled == null) return
    const next = !testEnabled; setTestEnabled(next); setBusyTest(true)
    const res = await fetch("/api/admin/paid-items-test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: next }) }).catch(() => null)
    const d = await res?.json().catch(() => null); setBusyTest(false)
    if (!res?.ok || !d?.ok) setTestEnabled(!next); else setTestEnabled(d.enabled)
  }
  async function setStatus(id: string, status: string) {
    await fetch("/api/admin/paid-orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status }) }).catch(() => null)
    load()
  }
  const cards = stats ? [
    ["کل سفارش‌ها", stats.total], ["در انتظار تأیید", stats.claimed], ["تأییدشده", stats.verified],
    ["چیده شده", stats.used], ["ردشده", stats.rejected], ["درآمد تأییدشده", `${fa(stats.revenue)} تومان`],
  ] as const : []
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-2xl border bg-card p-4">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-1 text-xl font-black">{typeof value === "number" ? fa(value) : value}</p>
          </div>
        ))}
      </div>
      <SectionCard title="چیدنی‌های خاص پولی" description="پرداخت با دارمت؛ پیش‌فرض خاموشه و خاموش باشه تو انتخاب‌گر نشون داده نمی‌شن.">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-xl border bg-muted/40"><Gem className="size-5" /></span>
          <div className="flex-1">
            <p className="text-sm font-bold">فعال بودن آیتم‌های پولی</p>
            <p className="text-xs text-muted-foreground">{tokenSet ? "توکن دارمت روی سروره؛ تأیید پرداخت خودکاره." : "توکن دارمت روی سرور نیست؛ سفارش‌ها رو اینجا دستی تطبیق و تأیید کن."}</p>
          </div>
          <Badge variant={enabled ? "success" : "outline"}>{enabled == null ? "…" : enabled ? "فعال" : "غیرفعال"}</Badge>
          <Button size="sm" disabled={busy || enabled == null} onClick={toggle}>{enabled ? "خاموش کن" : "روشن کن"}</Button>
        </div>
        <div className="mt-4 flex items-center gap-3 border-t pt-4">
          <span className="grid size-11 place-items-center rounded-xl border bg-muted/40"><Gem className="size-5" /></span>
          <div className="flex-1">
            <p className="text-sm font-bold">حالت تست فقط برای خودم</p>
            <p className="text-xs text-muted-foreground">وقتی روشنه و با نشست ادمین واردی، آیتم‌های پولی رو روی سفره می‌بینی و پرداخت واقعی دارمت رو تست می‌کنی؛ برای بقیه خاموشه، مگر کلید اصلی بالا روشن باشه.</p>
          </div>
          <Badge variant={testEnabled ? "success" : "outline"}>{testEnabled == null ? "…" : testEnabled ? "فعال" : "غیرفعال"}</Badge>
          <Button size="sm" variant="outline" disabled={busyTest || testEnabled == null} onClick={toggleTest}>{testEnabled ? "خاموش کن" : "روشن کن"}</Button>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {(Object.entries(PAID_ITEMS) as [ItemKind, number][]).map(([kind, price]) => (
            <div key={kind} className="rounded-xl border bg-muted/30 p-3 text-sm">
              <p className="font-bold">{ITEMS[kind]}</p>
              <p className="text-muted-foreground">{fa(price)} تومان</p>
            </div>
          ))}
        </div>
      </SectionCard>
      <SectionCard title="سفارش‌ها" description="کد سفارش باید تو پیام دونیت دارمت نوشته شده باشه و مبلغ دقیق باشه."
        action={<Button size="sm" variant="outline" onClick={load}><RefreshCw className="size-4" /> تازه کن</Button>}>
        {orders == null ? <Spinner /> : orders.length === 0 ? <p className="text-sm text-muted-foreground">هنوز سفارشی نیست.</p> : (
          <div className="divide-y">
            {orders.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                <span dir="ltr" className="font-mono font-bold">{o.code}</span>
                <span>{ITEMS[o.kind as ItemKind] ?? o.kind}</span>
                <span className="text-muted-foreground">{fa(o.amount)} تومان</span>
                <span className="text-xs text-muted-foreground">{new Date(o.createdAt).toLocaleString("fa-IR")}</span>
                <Badge variant={o.status === "claimed" ? "default" : "outline"}>{STATUS[o.status] ?? o.status}</Badge>
                <span className="ms-auto flex gap-1">
                  <Button size="sm" variant="outline" disabled={o.status === "used"} onClick={() => setStatus(o.id, "verified")}>تأیید</Button>
                  <Button size="sm" variant="ghost" disabled={o.status === "used"} onClick={() => setStatus(o.id, "rejected")}>رد</Button>
                </span>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  )
}
