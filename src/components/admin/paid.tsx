"use client"
import { useEffect, useState } from "react"
import { Gem, Gift, RefreshCw, Search } from "lucide-react"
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
type GiftLink = { id: string; token: string; kind: string; note: string; createdAt: number; status: "open" | "used" | "revoked"; usedAt?: number; placedGuest?: string; sofrehId?: string; sofrehName?: string; itemGone?: boolean }
type Activity = { id: string; code: string; kind: string; amount: number; status: string; createdAt: number; payClickedAt?: number; guest: string; nameKnown: boolean; sofrehId: string; sofrehName: string; placed: boolean }
const STATUS: Record<string, string> = { pending: "در انتظار پرداخت", claimed: "گفته پرداخت کرده", verified: "تأییدشده", rejected: "ردشده", used: "چیده شده" }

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

const GIFT_STATUS: Record<GiftLink["status"], string> = { open: "استفاده‌نشده", used: "چیده شده", revoked: "لغوشده" }

// Prices are typed by hand, so accept Persian/Arabic digits too.
function tomanOf(s: string) {
  const latin = s
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[^\d]/g, "")
  return latin ? Number(latin) : NaN
}

function GiftLinks({ list, onChange }: { list: GiftLink[] | null; onChange: (g: GiftLink[]) => void }) {
  const [kind, setKind] = useState<ItemKind>("chocolate")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [fresh, setFresh] = useState<GiftLink | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [shown, setShown] = useState(5)
  const linkOf = (g: GiftLink) => (typeof window === "undefined" ? "/gift/" : window.location.origin + "/gift/") + g.token
  async function copy(g: GiftLink) {
    try { await navigator.clipboard.writeText(linkOf(g)); setCopied(g.id); setTimeout(() => setCopied(null), 2000) } catch { setError("کپی نشد؛ لینک رو دستی انتخاب کن.") }
  }
  async function create() {
    setBusy(true); setError("")
    const res = await fetch("/api/admin/gifts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, note }) }).catch(() => null)
    const d = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !d?.gift) return setError(d?.error ?? "ساخته نشد، دوباره امتحان کن.")
    setFresh(d.gift); onChange(d.gifts ?? []); setNote("")
  }
  async function revoke(g: GiftLink) {
    if (!confirm("این لینک هدیه لغو بشه؟")) return
    const res = await fetch("/api/admin/gifts/" + g.id + "/revoke", { method: "POST" }).catch(() => null)
    const d = await res?.json().catch(() => null)
    if (!res?.ok) return setError(d?.error ?? "لغو نشد.")
    if (fresh?.id === g.id) setFresh(null)
    onChange(d.gifts ?? [])
  }
  return (
    <SectionCard title="هدیه با لینک" description="یه چیدنی پولی رو هدیه بده. هر لینک فقط یه بار کار می‌کنه؛ هر کسی لینک رو باز کنه می‌تونه اون چیدنی رو رایگان روی سفره‌ای که دوست داره بذاره.">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex gap-1">
          {(Object.keys(PAID_ITEMS) as ItemKind[]).map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
              className={"flex flex-col items-center gap-1 rounded-xl border px-3 py-2 text-xs " + (kind === k ? "border-primary bg-primary/10 font-bold" : "bg-muted/30")}>
              <ItemArt kind={k} className="size-9" />
              {ITEMS[k]}
            </button>
          ))}
        </div>
        <div className="min-w-40 flex-1">
          <label htmlFor="gift-note" className="mb-1 block text-xs text-muted-foreground">برای کی؟ (اختیاری، فقط خودت می‌بینی)</label>
          <Input id="gift-note" value={note} maxLength={60} onChange={(e) => setNote(e.target.value)} placeholder="مثلاً سارا" />
        </div>
        <Button disabled={busy} onClick={create}><Gift className="size-4" /> ساخت لینک هدیه</Button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      {fresh && (
        <div className="mt-3 rounded-xl border border-primary/40 bg-primary/5 p-3 text-sm">
          <p className="font-bold">لینک هدیهٔ {ITEMS[fresh.kind as ItemKind]} آماده‌ست:</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input readOnly dir="ltr" value={linkOf(fresh)} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 rounded-lg border bg-background px-2 py-1.5 text-left font-mono text-xs" />
            <Button size="sm" onClick={() => copy(fresh)}>{copied === fresh.id ? "کپی شد" : "کپی لینک"}</Button>
          </div>
        </div>
      )}
      <div className="mt-4 border-t pt-2">
        {list == null ? <Spinner /> : list.length === 0 ? <p className="py-2 text-sm text-muted-foreground">هنوز هدیه‌ای نساختی.</p> : (
          <div className="divide-y">
            {list.slice(0, shown).map((g) => (
              <div key={g.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                <ItemArt kind={g.kind as ItemKind} className="size-8" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{ITEMS[g.kind as ItemKind] ?? g.kind}{g.note && <span className="font-normal text-muted-foreground"> · یادداشت: {g.note}</span>}</span>
                  <span className="block text-xs text-muted-foreground">{new Date(g.createdAt).toLocaleString("fa-IR")}
                    {g.status === "used" && <> · گذاشت: {g.placedGuest || "بی‌نام"} · روی: <a href={"/s/" + g.sofrehId} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">{g.sofrehName || "سفره"}</a>{g.itemGone && " (از سفره حذف شده)"}</>}
                  </span>
                  {g.status === "open" && <span dir="ltr" className="block truncate text-left font-mono text-xs text-muted-foreground">{linkOf(g)}</span>}
                </span>
                <Badge variant={g.status === "used" ? "success" : "outline"}>{GIFT_STATUS[g.status]}</Badge>
                {g.status === "open" && <Button size="sm" variant="outline" onClick={() => copy(g)}>{copied === g.id ? "کپی شد" : "کپی لینک"}</Button>}
                {g.status === "open" && <Button size="sm" variant="ghost" onClick={() => revoke(g)}>لغو</Button>}
              </div>
            ))}
            {list.length > shown && <div className="pt-3 text-center"><Button size="sm" variant="ghost" onClick={() => setShown(shown + 5)}>نمایش بیشتر ({fa(list.length - shown)})</Button></div>}
          </div>
        )}
      </div>
    </SectionCard>
  )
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
  const [gifts, setGifts] = useState<GiftLink[] | null>(null)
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
    if (res?.ok) { setOrders(d.orders ?? []); setEnabled(!!d.enabled); setTestEnabled(!!d.adminTestEnabled); setStats(d.stats ?? null); setTokenSet(!!d.darametTokenSet); setPlacements(d.placements ?? []); setActivity(d.activity ?? []); setGifts((g) => d.gifts ?? g ?? []); setPrices(d.prices ?? null); setPriceDraft((prev) => prev ?? Object.fromEntries(Object.entries(d.prices ?? {}).map(([k, v]) => [k, String(v)]))) }
    else { setOrders([]); setPlacements([]); setActivity([]); setGifts([]) }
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
      <GiftLinks list={gifts} onChange={setGifts} />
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
