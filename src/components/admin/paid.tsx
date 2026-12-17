"use client"
import { useEffect, useState } from "react"
import { Gem, RefreshCw, Search } from "lucide-react"
import { Input } from "@/components/ui/input"
import { ItemArt } from "@/components/art/items"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { fa } from "@/lib/format"
import { ITEMS, PAID_ITEMS, type ItemKind } from "@/lib/catalog"
import { SectionCard } from "@/components/admin/primitives"

type Order = { id: string; code: string; kind: string; amount: number; status: string; createdAt: number }
type Stats = { total: number; claimed: number; verified: number; used: number; rejected: number; revenue: number }
type Placement = { itemId: string; kind: string; guest: string; guestKey: string; adminItem: boolean; reported: boolean; createdAt: number; sofrehId: string; sofrehName: string; username?: string | null; deleted: boolean; orderCode?: string; amount?: number; gift?: boolean }
type Activity = { id: string; code: string; kind: string; amount: number; status: string; createdAt: number; payClickedAt?: number; guest: string; nameKnown: boolean; sofrehId: string; sofrehName: string; placed: boolean }
const STATUS: Record<string, string> = { pending: "در انتظار پرداخت", claimed: "گفته پرداخت کرده", verified: "تأییدشده", rejected: "ردشده", used: "چیده شده", redeemed: "چیده شده", expired: "منقضی", refunded: "برگشت‌خورده", manual_review: "بررسی دستی" }

function kindsText(kinds: Record<string, number>) {
  return Object.entries(kinds).map(([k, n]) => `${ITEMS[k as ItemKind] ?? k}${n > 1 ? ` ×${fa(n)}` : ""}`).join("، ")
}
function KindIcons({ kinds }: { kinds: Record<string, number> }) {
  return <span className="flex shrink-0 -space-x-1 space-x-reverse">{Object.keys(kinds).map((k) => <ItemArt key={k} kind={k as ItemKind} className="size-8" />)}</span>
}

function ListPager({ page, count, pageSize, onPage }: { page: number; count: number; pageSize: number; onPage: (p: number) => void }) {
  if (count <= pageSize) return null
  const pages = Math.ceil(count / pageSize)
  const cur = Math.min(page, pages - 1)
  return (
    <div className="flex items-center justify-center gap-2 pt-3">
      <Button size="sm" variant="outline" disabled={cur === 0} onClick={() => onPage(cur - 1)}>قبلی</Button>
      <span className="text-xs text-muted-foreground">{fa(cur + 1)} از {fa(pages)}</span>
      <Button size="sm" variant="outline" disabled={cur >= pages - 1} onClick={() => onPage(cur + 1)}>بعدی</Button>
    </div>
  )
}

function PaidSofrehs({ list }: { list: Placement[] | null }) {
  const [page, setPage] = useState(0)
  const pageSize = 8
  const groups = new Map<string, { id: string; name: string; username?: string | null; deleted: boolean; count: number; gifts: number; kinds: Record<string, number>; guests: string[]; lastAt: number }>()
  for (const p of list ?? []) {
    const g = groups.get(p.sofrehId) ?? { id: p.sofrehId, name: p.sofrehName, username: p.username, deleted: p.deleted, count: 0, gifts: 0, kinds: {}, guests: [], lastAt: 0 }
    if (p.gift) g.gifts++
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
          {rows.slice(Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1)) * pageSize, Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1)) * pageSize + pageSize).map((g) => (
            <div key={g.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
              <KindIcons kinds={g.kinds} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold"><a href={"/s/" + g.id} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">{g.name}</a>{g.username && <span dir="ltr" className="ms-2 text-xs font-normal text-muted-foreground">@{g.username}</span>}</span>
                <span className="block text-xs text-muted-foreground">{kindsText(g.kinds)} · گذاشتن: {g.guests.join("، ")}</span>
                <span className="block text-xs text-muted-foreground">آخرین: {new Date(g.lastAt).toLocaleString("fa-IR")}</span>
              </span>
              {g.deleted && <Badge variant="destructive">حذف‌شده</Badge>}
              {g.gifts > 0 && <Badge variant="secondary">{fa(g.gifts)} هدیه</Badge>}
              <Badge variant="outline">{fa(g.count)} چیدنی پولی</Badge>
            </div>
          ))}
          <ListPager page={page} count={rows.length} pageSize={pageSize} onPage={setPage} />
        </div>
      )}
    </SectionCard>
  )
}

function PaidGuests({ list }: { list: Placement[] | null }) {
  const [page, setPage] = useState(0)
  const pageSize = 8
  const groups = new Map<string, { key: string; names: string[]; admin: boolean; gift: boolean; count: number; paid: number; kinds: Record<string, number>; sofrehs: { id: string; name: string }[]; lastAt: number }>()
  for (const p of list ?? []) {
    const key = p.gift ? "gift:" + p.itemId : p.adminItem ? "admin:" + (p.guest || "") : p.guestKey || "name:" + p.guest
    const g = groups.get(key) ?? { key, names: [], admin: p.adminItem, gift: !!p.gift, count: 0, paid: 0, kinds: {}, sofrehs: [], lastAt: 0 }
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
          {rows.slice(Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1)) * pageSize, Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1)) * pageSize + pageSize).map((g) => (
            <div key={g.key} className="flex flex-wrap items-center gap-2 py-3 text-sm">
              <KindIcons kinds={g.kinds} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">{g.names.join("، ")}</span>
                <span className="block text-xs text-muted-foreground">{kindsText(g.kinds)} · روی: {g.sofrehs.map((s, i) => <span key={s.id}>{i > 0 && "، "}<a href={"/s/" + s.id} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">{s.name}</a></span>)}</span>
                <span className="block text-xs text-muted-foreground">آخرین: {new Date(g.lastAt).toLocaleString("fa-IR")}{g.paid > 0 && ` · ${fa(g.paid)} تومان`}</span>
              </span>
              {g.admin && <Badge>ادمین (رایگان)</Badge>}
              {g.gift && <Badge variant="secondary">هدیه با لینک</Badge>}
              <Badge variant="outline">{fa(g.count)} چیدنی پولی</Badge>
            </div>
          ))}
          <ListPager page={page} count={rows.length} pageSize={pageSize} onPage={setPage} />
        </div>
      )}
    </SectionCard>
  )
}


type ActivityFilter = "all" | "clicked" | "paid" | "placed"
const ACTIVITY_FILTERS: [ActivityFilter, string][] = [["all", "همه"], ["clicked", "دکمه پرداخت رو زده"], ["paid", "پرداخت تأییدشده"], ["placed", "چیده شده"]]

function norm(s: string) {
  return s
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\u200c/g, " ")
    .toLowerCase().trim()
}
function hit(q: string, ...fields: (string | number | null | undefined)[]) {
  if (!q) return true
  return fields.some((f) => f != null && norm(String(f)).includes(q))
}

function PaidActivity({ list, onStatus }: { list: Activity[] | null; onStatus: (id: string, status: string) => void }) {
  const [filter, setFilter] = useState<ActivityFilter>("all")
  const [page, setPage] = useState(0)
  const [query, setQuery] = useState("")
  const pageSize = 8
  const q = norm(query)
  const rows = (list ?? []).filter((a) =>
    (filter === "clicked" ? !!a.payClickedAt : filter === "paid" ? a.status === "verified" || a.status === "used" : filter === "placed" ? a.placed || a.status === "used" : true)
    && hit(q, a.guest, a.code, a.sofrehName, ITEMS[a.kind as ItemKind] ?? a.kind, a.amount, STATUS[a.status] ?? a.status))
  const clicked = (list ?? []).filter((a) => a.payClickedAt).length
  return (
    <SectionCard title="پرداخت‌ها" description={list ? `${fa(list.length)} سفارش · ${fa(clicked)} نفر دکمه «پرداخت تو دارمت» رو زدن. اسم مهمون موقع چیدن نوشته می‌شه.` : "هر سفارش با اسم، سفره، آیتم و اینکه دکمه پرداخت زده شده یا نه."}>
      <div className="relative mb-2">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input id="paid-orders-search" aria-label="جست‌وجوی سفارش" value={query} onChange={(e) => { setQuery(e.target.value); setPage(0) }} placeholder="جست‌وجو: کد سفارش، اسم، سفره، چیدنی، مبلغ…" className="h-11 ps-9" />
      </div>
      <div className="mb-2 flex flex-wrap gap-1">
        {ACTIVITY_FILTERS.map(([k, label]) => (
          <Button key={k} size="sm" variant={filter === k ? "default" : "outline"} onClick={() => { setFilter(k); setPage(0) }}>{label}</Button>
        ))}
      </div>
      {list == null ? <Spinner /> : rows.length === 0 ? <p className="text-sm text-muted-foreground">موردی نیست.</p> : (
        <div className="divide-y">
          {rows.slice(page * pageSize, page * pageSize + pageSize).map((a) => {
            const name = a.guest
              ? a.placed ? a.guest : `${a.guest} (اسم قبلی همین مهمون)`
              : "هنوز اسم ننوشته"
            return (
              <div key={a.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                <ItemArt kind={a.kind as ItemKind} className="size-8" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{name}</span>
                  <span className="block text-xs text-muted-foreground">{ITEMS[a.kind as ItemKind] ?? a.kind} · روی: <a href={"/s/" + a.sofrehId} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">{a.sofrehName || "سفره"}</a> · <span dir="ltr" className="font-mono">{a.code}</span> · {fa(a.amount)} تومان</span>
                  <span className="block text-xs text-muted-foreground">{new Date(a.createdAt).toLocaleString("fa-IR")}</span>
                </span>
                <Badge variant={a.payClickedAt ? "default" : "outline"}>{a.payClickedAt ? "دکمه پرداخت رو زده" : "دکمه پرداخت رو نزده"}</Badge>
                <Badge variant={a.status === "verified" || a.status === "used" ? "success" : "outline"}>{STATUS[a.status] ?? a.status}</Badge>
                {a.placed && <Badge variant="success">چیده شده</Badge>}
                <span className="flex gap-1">
                  <Button size="sm" variant="outline" disabled={a.status === "used" || a.status === "verified"} onClick={() => onStatus(a.id, "verified")}>تأیید</Button>
                  <Button size="sm" variant="ghost" disabled={a.status === "used" || a.status === "rejected"} onClick={() => onStatus(a.id, "rejected")}>رد</Button>
                </span>
              </div>
            )
          })}
          {rows.length > pageSize && (
            <div className="flex items-center justify-center gap-2 pt-3">
              <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>قبلی</Button>
              <span className="text-xs text-muted-foreground">{fa(page + 1)} از {fa(Math.ceil(rows.length / pageSize))}</span>
              <Button size="sm" variant="outline" disabled={(page + 1) * pageSize >= rows.length} onClick={() => setPage(page + 1)}>بعدی</Button>
            </div>
          )}
        </div>
      )}
    </SectionCard>
  )
}

// Prices are typed by hand, so accept Persian/Arabic digits too.
function tomanOf(s: string) {
  const latin = s
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[^\d]/g, "")
  return latin ? Number(latin) : NaN
}

type PaidTab = "sofrehs" | "guests" | "payments"
const PAID_TABS: [PaidTab, string][] = [["sofrehs", "سفره‌هایی که چیدنی پولی روشون گذاشته شده"], ["guests", "کسایی که چیدنی پولی گذاشتن"], ["payments", "پرداخت‌ها"]]

export function PaidPage() {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [testEnabled, setTestEnabled] = useState<boolean | null>(null)
  const [orders, setOrders] = useState<Order[] | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [tokenSet, setTokenSet] = useState(false)
  const [placements, setPlacements] = useState<Placement[] | null>(null)
  const [activity, setActivity] = useState<Activity[] | null>(null)
  const [prices, setPrices] = useState<Record<string, number> | null>(null)
  const [priceDraft, setPriceDraft] = useState<Record<string, string> | null>(null)
  const [priceBusy, setPriceBusy] = useState(false)
  const [priceMsg, setPriceMsg] = useState("")
  const [busy, setBusy] = useState(false)
  const [busyTest, setBusyTest] = useState(false)
  const [tab, setTab] = useState<PaidTab>("payments")
  async function load() {
    const res = await fetch("/api/admin/paid-orders").catch(() => null)
    const d = await res?.json().catch(() => null)
    if (res?.ok) { setOrders(d.orders ?? []); setEnabled(!!d.enabled); setTestEnabled(!!d.adminTestEnabled); setStats(d.stats ?? null); setTokenSet(!!d.darametTokenSet); setPlacements(d.placements ?? []); setActivity(d.activity ?? []); setPrices(d.prices ?? null); setPriceDraft((prev) => prev ?? Object.fromEntries(Object.entries(d.prices ?? {}).map(([k, v]) => [k, String(v)]))) }
    else { setOrders([]); setPlacements([]); setActivity([]) }
  }
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t) }, [])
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
  async function savePrices() {
    if (!priceDraft) return
    const next: Record<string, number> = {}
    for (const [k, v] of Object.entries(priceDraft)) {
      const n = tomanOf(v)
      if (!Number.isInteger(n) || n <= 0) return setPriceMsg("قیمت‌ها باید عدد مثبت باشن.")
      next[k] = n
    }
    setPriceBusy(true); setPriceMsg("")
    const res = await fetch("/api/admin/paid-prices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prices: next }) }).catch(() => null)
    const d = await res?.json().catch(() => null)
    setPriceBusy(false)
    if (!res?.ok || !d?.ok) return setPriceMsg(d?.error ?? "ذخیره نشد، دوباره امتحان کن.")
    setPrices(d.prices ?? next)
    setPriceDraft(Object.fromEntries(Object.entries(d.prices ?? next).map(([k, v]) => [k, String(v)])))
    setPriceMsg("ذخیره شد.")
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
        <div className="mt-4 grid gap-2 border-t pt-4 sm:grid-cols-3">
          {(Object.keys(PAID_ITEMS) as ItemKind[]).map((kind) => (
            <label key={kind} className="rounded-xl border bg-muted/30 p-3 text-sm">
              <span className="font-bold">{ITEMS[kind]}</span>
              <Input
                dir="ltr"
                inputMode="numeric"
                aria-label={"قیمت " + ITEMS[kind]}
                value={priceDraft?.[kind] ?? ""}
                onChange={(e) => setPriceDraft({ ...(priceDraft ?? {}), [kind]: e.target.value })}
                className="mt-2 h-9 text-left"
              />
              <span className="mt-1 block text-xs text-muted-foreground">{prices?.[kind] != null ? "الان: " + fa(prices[kind]) + " تومان" : ""}</span>
            </label>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={priceBusy || !priceDraft} onClick={savePrices}>{priceBusy ? "دارم ذخیره می‌کنم…" : "ذخیره قیمت‌ها"}</Button>
          {priceMsg && <span className="text-xs text-muted-foreground">{priceMsg}</span>}
        </div>
      </SectionCard>
      <div className="flex flex-wrap gap-1 rounded-2xl border bg-card p-1" role="tablist" aria-label="بخش‌های پولی‌ها">
        {PAID_TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" id={"paid-tab-" + k} aria-selected={tab === k} aria-controls={"paid-panel-" + k} onClick={() => setTab(k)}
            className={"rounded-xl px-3 py-2 text-sm transition " + (tab === k ? "bg-primary font-bold text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
            {label}
          </button>
        ))}
      </div>
      {tab === "payments" && (
        <div role="tabpanel" id="paid-panel-payments" aria-labelledby="paid-tab-payments">
          <PaidActivity list={activity} onStatus={setStatus} />
        </div>
      )}
      {tab === "sofrehs" && <div role="tabpanel" id="paid-panel-sofrehs" aria-labelledby="paid-tab-sofrehs"><PaidSofrehs list={placements} /></div>}
      {tab === "guests" && <div role="tabpanel" id="paid-panel-guests" aria-labelledby="paid-tab-guests"><PaidGuests list={placements} /></div>}
      <GiftOrders />
      <OrdersList orders={orders} onStatus={setStatus} onReload={load} />
    </div>
  )
}

function OrdersList({ orders, onStatus, onReload }: { orders: Order[] | null; onStatus: (id: string, status: string) => void; onReload: () => void }) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(0)
  const pageSize = 8
  const rows = orders ?? []
  return (
      <SectionCard title="سفارش‌ها" description="همون سفارش‌ها، بدون اسم. سرچ و تأیید اصلی بالاست."
        action={<div className="flex gap-1"><Button size="sm" variant="outline" onClick={() => setOpen(!open)}>{open ? "بستن" : "نمایش"}</Button><Button size="sm" variant="outline" onClick={onReload}><RefreshCw className="size-4" /> تازه کن</Button></div>}>
        {!open ? <p className="text-sm text-muted-foreground">برای اینکه صفحه بلند نشه، این لیست بسته‌ست.</p> : orders == null ? <Spinner /> : orders.length === 0 ? <p className="text-sm text-muted-foreground">هنوز سفارشی نیست.</p> : (
          <div className="divide-y">
            {rows.slice(page * pageSize, page * pageSize + pageSize).map((o) => (
              <div key={o.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                <span dir="ltr" className="font-mono font-bold">{o.code}</span>
                <span>{ITEMS[o.kind as ItemKind] ?? o.kind}</span>
                <span className="text-muted-foreground">{fa(o.amount)} تومان</span>
                <span className="text-xs text-muted-foreground">{new Date(o.createdAt).toLocaleString("fa-IR")}</span>
                <Badge variant={o.status === "claimed" ? "default" : "outline"}>{STATUS[o.status] ?? o.status}</Badge>
                <span className="ms-auto flex gap-1">
                  <Button size="sm" variant="outline" disabled={o.status === "used"} onClick={() => onStatus(o.id, "verified")}>تأیید</Button>
                  <Button size="sm" variant="ghost" disabled={o.status === "used"} onClick={() => onStatus(o.id, "rejected")}>رد</Button>
                </span>
              </div>
            ))}
            {rows.length > pageSize && (
              <div className="flex items-center justify-center gap-2 pt-3">
                <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>قبلی</Button>
                <span className="text-xs text-muted-foreground">{fa(page + 1)} از {fa(Math.ceil(rows.length / pageSize))}</span>
                <Button size="sm" variant="outline" disabled={(page + 1) * pageSize >= rows.length} onClick={() => setPage(page + 1)}>بعدی</Button>
              </div>
            )}
          </div>
        )}
      </SectionCard>
  )
}

type GiftOrder = { id: string; code: string; kind: string; amount: number; status: string; productId?: string; darametRef?: string; createdAt: number; expiresAt?: number }
type PlusSale = { id: string; ref: string; productId?: string; kind?: string; amount: number; matchedOrderId?: string; createdAt: number }

// Daramet Plus gift orders: approve/reject/refund by hand, and import
// Plus sales from the Daramet panel (one per line:
// ref,email,amount,kind,productId — email/kind/productId optional)
// to auto-match open orders. A sale verifies at most one order.
function GiftOrders() {
  const [orders, setOrders] = useState<GiftOrder[] | null>(null)
  const [sales, setSales] = useState<PlusSale[]>([])
  const [importText, setImportText] = useState("")
  const [msg, setMsg] = useState("")
  const [busy, setBusy] = useState(false)
  async function load() {
    const res = await fetch("/api/admin/gift-orders").catch(() => null)
    const d = await res?.json().catch(() => null)
    if (res?.ok) { setOrders(d.orders ?? []); setSales(d.sales ?? []) }
    else setOrders([])
  }
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t) }, [])
  async function act(id: string, action: string) {
    await fetch("/api/admin/gift-orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action }) }).catch(() => null)
    load()
  }
  async function importSales() {
    const lines = importText.split("\n").map((l) => l.trim()).filter(Boolean)
    const parsed = lines.map((l) => {
      const [ref, email, amount, kind, productId] = l.split(",").map((x) => x?.trim() ?? "")
      return { ref, email, amount: tomanOf(amount ?? ""), kind, productId }
    })
    if (!parsed.length || parsed.some((x) => !x.ref || !Number.isInteger(x.amount) || x.amount <= 0)) {
      return setMsg("هر خط: مرجع خرید،ایمیل،مبلغ تومان،چیدنی،شناسه محصول")
    }
    setBusy(true); setMsg("")
    const res = await fetch("/api/admin/plus-sales/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sales: parsed }) }).catch(() => null)
    const d = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !d?.ok) return setMsg(d?.error ?? "وارد نشد، دوباره امتحان کن.")
    setMsg(`${fa(d.imported)} فروش وارد شد، ${fa(d.matched)} سفارش تأیید شد.`)
    setImportText("")
    load()
  }
  return (
    <SectionCard title="سفارش‌های دارمت پلاس" description="خرید هدیه از پلاس، چیدن و نامه روی سایت. لینک تحویل دارمت به‌تنهایی چیزی رو باز نمی‌کنه.">
      {orders == null ? <Spinner /> : orders.length === 0 ? <p className="text-sm text-muted-foreground">هنوز سفارش پلاسی نیست. لینک محصول هر چیدنی رو تو «چیدنی‌ها» بذار تا فروخته بشه.</p> : (
        <div className="divide-y">
          {orders.slice(0, 30).map((o) => (
            <div key={o.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
              <ItemArt kind={o.kind as ItemKind} className="size-8" />
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{ITEMS[o.kind as ItemKind] ?? o.kind} · {fa(o.amount)} تومان</span>
                <span className="block text-xs text-muted-foreground">
                  <span dir="ltr" className="font-mono">{o.code}</span>
                  {o.darametRef ? <> · مرجع: <span dir="ltr" className="font-mono">{o.darametRef}</span></> : ""}
                  {" · "}{new Date(o.createdAt).toLocaleString("fa-IR")}
                </span>
              </span>
              <Badge variant={o.status === "verified" || o.status === "redeemed" ? "success" : o.status === "manual_review" ? "default" : "outline"}>{STATUS[o.status] ?? o.status}</Badge>
              <span className="flex gap-1">
                <Button size="sm" variant="outline" disabled={o.status === "verified" || o.status === "redeemed" || o.status === "refunded"} onClick={() => act(o.id, "approve")}>تأیید</Button>
                <Button size="sm" variant="ghost" disabled={o.status === "redeemed" || o.status === "rejected" || o.status === "refunded"} onClick={() => act(o.id, "reject")}>رد</Button>
                <Button size="sm" variant="ghost" disabled={o.status === "refunded"} onClick={() => act(o.id, "refund")}>برگشت</Button>
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="mt-4 border-t pt-4">
        <p className="text-sm font-bold">وارد کردن فروش‌های پلاس</p>
        <p className="mt-1 text-xs leading-6 text-muted-foreground">
          از پنل دارمت، هر خط یه فروش: مرجع خرید،ایمیل،مبلغ تومان،چیدنی،شناسه محصول. سفارش‌های باز خودکار تطبیق و تأیید می‌شن؛ هر فروش فقط یه سفارش رو تأیید می‌کنه.
          {sales.length > 0 ? ` تا حالا ${fa(sales.length)} فروش وارد شده، ${fa(sales.filter((x) => x.matchedOrderId).length)} تاش تطبیق خورده.` : ""}
        </p>
        <textarea
          aria-label="فروش‌های پلاس"
          dir="ltr"
          rows={4}
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder={"PLUS-100,buyer@example.com,50000,beetroot,plus-laboo-1"}
          className="mt-2 w-full rounded-xl border bg-background p-3 text-left font-mono text-xs"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={busy || !importText.trim()} onClick={importSales}>{busy ? "دارم وارد می‌کنم…" : "وارد کن و تطبیق بده"}</Button>
          {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
        </div>
      </div>
    </SectionCard>
  )
}
