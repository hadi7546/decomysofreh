"use client"
import { useEffect, useState } from "react"
import { Gem, RefreshCw } from "lucide-react"
import { ItemArt } from "@/components/art/items"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { fa } from "@/lib/format"
import { ITEMS, PAID_ITEMS, type ItemKind } from "@/lib/catalog"
import { SectionCard } from "@/components/admin/primitives"

type Order = { id: string; code: string; kind: string; amount: number; status: string; createdAt: number }
type Stats = { total: number; claimed: number; verified: number; used: number; rejected: number; revenue: number }
type Placement = { itemId: string; kind: string; guest: string; guestKey: string; adminItem: boolean; reported: boolean; createdAt: number; sofrehId: string; sofrehName: string; username?: string | null; deleted: boolean; orderCode?: string; amount?: number }
const STATUS: Record<string, string> = { pending: "در انتظار پرداخت", claimed: "گفته پرداخت کرده", verified: "تأییدشده", rejected: "ردشده", used: "چیده شده" }

function kindsText(kinds: Record<string, number>) {
  return Object.entries(kinds).map(([k, n]) => `${ITEMS[k as ItemKind] ?? k}${n > 1 ? ` ×${fa(n)}` : ""}`).join("، ")
}
function KindIcons({ kinds }: { kinds: Record<string, number> }) {
  return <span className="flex shrink-0 -space-x-1 space-x-reverse">{Object.keys(kinds).map((k) => <ItemArt key={k} kind={k as ItemKind} className="size-8" />)}</span>
}

function PaidSofrehs({ list }: { list: Placement[] | null }) {
  const groups = new Map<string, { id: string; name: string; username?: string | null; deleted: boolean; count: number; kinds: Record<string, number>; guests: string[]; lastAt: number }>()
  for (const p of list ?? []) {
    const g = groups.get(p.sofrehId) ?? { id: p.sofrehId, name: p.sofrehName, username: p.username, deleted: p.deleted, count: 0, kinds: {}, guests: [], lastAt: 0 }
    g.count++; g.kinds[p.kind] = (g.kinds[p.kind] ?? 0) + 1
    const who = p.guest || "بی‌نام"
    if (!g.guests.includes(who)) g.guests.push(who)
    g.lastAt = Math.max(g.lastAt, p.createdAt)
    groups.set(p.sofrehId, g)
  }
  const rows = [...groups.values()].sort((a, b) => b.count - a.count || b.lastAt - a.lastAt)
  return (
    <SectionCard title="سفره‌هایی که چیدنی پولی روشون گذاشته شده" description={list ? `${fa(rows.length)} سفره، ${fa(list.length)} چیدنی پولی` : "سفره‌هایی که روشون قندون، گل یا انار طلایی چیده شده."}>
      {list == null ? <Spinner /> : rows.length === 0 ? <p className="text-sm text-muted-foreground">هنوز روی هیچ سفره‌ای چیدنی پولی گذاشته نشده.</p> : (
        <div className="divide-y">
          {rows.map((g) => (
            <div key={g.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
              <KindIcons kinds={g.kinds} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold"><a href={"/s/" + g.id} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">{g.name}</a>{g.username && <span dir="ltr" className="ms-2 text-xs font-normal text-muted-foreground">@{g.username}</span>}</span>
                <span className="block text-xs text-muted-foreground">{kindsText(g.kinds)} · گذاشتن: {g.guests.join("، ")}</span>
                <span className="block text-xs text-muted-foreground">آخرین: {new Date(g.lastAt).toLocaleString("fa-IR")}</span>
              </span>
              {g.deleted && <Badge variant="destructive">حذف‌شده</Badge>}
              <Badge variant="outline">{fa(g.count)} چیدنی پولی</Badge>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  )
}

function PaidGuests({ list }: { list: Placement[] | null }) {
  const groups = new Map<string, { key: string; names: string[]; admin: boolean; count: number; paid: number; kinds: Record<string, number>; sofrehs: { id: string; name: string }[]; lastAt: number }>()
  for (const p of list ?? []) {
    const key = p.adminItem ? "admin:" + (p.guest || "") : p.guestKey || "name:" + p.guest
    const g = groups.get(key) ?? { key, names: [], admin: p.adminItem, count: 0, paid: 0, kinds: {}, sofrehs: [], lastAt: 0 }
    const who = p.guest || "بی‌نام"
    if (!g.names.includes(who)) g.names.push(who)
    g.count++; g.paid += p.amount ?? 0; g.kinds[p.kind] = (g.kinds[p.kind] ?? 0) + 1
    if (!g.sofrehs.some((s) => s.id === p.sofrehId)) g.sofrehs.push({ id: p.sofrehId, name: p.sofrehName })
    g.lastAt = Math.max(g.lastAt, p.createdAt)
    groups.set(key, g)
  }
  const rows = [...groups.values()].sort((a, b) => b.count - a.count || b.lastAt - a.lastAt)
  return (
    <SectionCard title="کسایی که چیدنی پولی گذاشتن" description={list ? `${fa(rows.length)} نفر` : "هر مهمون با اسمی که موقع چیدن نوشته."}>
      {list == null ? <Spinner /> : rows.length === 0 ? <p className="text-sm text-muted-foreground">هنوز کسی چیدنی پولی نذاشته.</p> : (
        <div className="divide-y">
          {rows.map((g) => (
            <div key={g.key} className="flex flex-wrap items-center gap-2 py-3 text-sm">
              <KindIcons kinds={g.kinds} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">{g.names.join("، ")}</span>
                <span className="block text-xs text-muted-foreground">{kindsText(g.kinds)} · روی: {g.sofrehs.map((s, i) => <span key={s.id}>{i > 0 && "، "}<a href={"/s/" + s.id} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">{s.name}</a></span>)}</span>
                <span className="block text-xs text-muted-foreground">آخرین: {new Date(g.lastAt).toLocaleString("fa-IR")}{g.paid > 0 && ` · ${fa(g.paid)} تومان`}</span>
              </span>
              {g.admin && <Badge>ادمین (رایگان)</Badge>}
              <Badge variant="outline">{fa(g.count)} چیدنی پولی</Badge>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  )
}

export function PaidPage() {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [testEnabled, setTestEnabled] = useState<boolean | null>(null)
  const [orders, setOrders] = useState<Order[] | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [tokenSet, setTokenSet] = useState(false)
  const [placements, setPlacements] = useState<Placement[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [busyTest, setBusyTest] = useState(false)
  async function load() {
    const res = await fetch("/api/admin/paid-orders").catch(() => null)
    const d = await res?.json().catch(() => null)
    if (res?.ok) { setOrders(d.orders ?? []); setEnabled(!!d.enabled); setTestEnabled(!!d.adminTestEnabled); setStats(d.stats ?? null); setTokenSet(!!d.darametTokenSet); setPlacements(d.placements ?? []) }
    else { setOrders([]); setPlacements([]) }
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
            <p className="text-sm font-bold">برای خودت رایگانه</p>
            <p className="text-xs text-muted-foreground">با نشست ادمین آیتم‌های پولی رو همیشه می‌بینی و بدون پرداخت می‌چینی. این کلید دیگه اثری نداره.</p>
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
      <PaidSofrehs list={placements} />
      <PaidGuests list={placements} />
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
