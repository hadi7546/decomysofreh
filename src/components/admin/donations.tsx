"use client"
import { useEffect, useState } from "react"
import { RefreshCw, Search } from "lucide-react"
import { ItemArt } from "@/components/art/items"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { fa } from "@/lib/format"
import { ITEMS, type ItemKind } from "@/lib/catalog"
import { SectionCard } from "@/components/admin/primitives"

type Donation = { id: string; donator: string; username?: string; message: string; amount: number; timestamp: number; orderCode?: string; orderKind?: string; orderStatus?: string }
type Resp = { tokenSet: boolean; page: number; donations: Donation[]; hasMore?: boolean; error?: string }
type Placement = { itemId: string; kind: string; guest: string; guestKey: string; adminItem: boolean; reported: boolean; createdAt: number; sofrehId: string; sofrehName: string; username?: string | null; deleted: boolean; orderCode?: string; amount?: number; gift?: boolean }
type Activity = { id: string; code: string; kind: string; amount: number; status: string; createdAt: number; payClickedAt?: number; guest: string; nameKnown: boolean; sofrehId: string; sofrehName: string; placed: boolean }
const STATUS: Record<string, string> = { pending: "در انتظار پرداخت", claimed: "گفته پرداخت کرده", verified: "تأییدشده", rejected: "ردشده", used: "چیده شده" }

type Tab = "donations" | "sofrehs" | "placed"
const TABS: [Tab, string][] = [["donations", "دونیت‌ها و پیام‌هاشون"], ["sofrehs", "سفره‌هایی که چیدنی پولی روشون گذاشته شده"], ["placed", "چیدنی‌های پولی که گذاشته شده"]]

// Persian/Arabic digits -> ASCII, Arabic letters -> Persian, lowercase.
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
function kindName(k?: string) { return k ? ITEMS[k as ItemKind] ?? k : "" }

function kindsText(kinds: Record<string, number>) {
  return Object.entries(kinds).map(([k, n]) => `${kindName(k)}${n > 1 ? ` ×${fa(n)}` : ""}`).join("، ")
}
function KindIcons({ kinds }: { kinds: Record<string, number> }) {
  return <span className="flex shrink-0 -space-x-1 space-x-reverse">{Object.keys(kinds).map((k) => <ItemArt key={k} kind={k as ItemKind} className="size-8" />)}</span>
}

export function DonationsPage() {
  const [tab, setTab] = useState<Tab>("donations")
  const [query, setQuery] = useState("")
  const q = norm(query)
  const [pages, setPages] = useState<Donation[][]>([])
  const [page, setPage] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [tokenSet, setTokenSet] = useState<boolean | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [onlyMsg, setOnlyMsg] = useState(false)
  const [placements, setPlacements] = useState<Placement[] | null>(null)
  const [activity, setActivity] = useState<Activity[] | null>(null)

  async function load(n: number, reset = false) {
    setBusy(true)
    const res = await fetch("/api/admin/donations?page=" + n).catch(() => null)
    const d: Resp | null = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !d) { setError("دونیت‌ها بارگیری نشد."); if (reset) setPages([]); return }
    setTokenSet(d.tokenSet)
    setError(d.error ?? "")
    setPages((ps) => (reset ? [d.donations ?? []] : [...ps.slice(0, n - 1), d.donations ?? []]))
    setPage(n)
    setHasMore(!!d.hasMore)
  }
  async function loadPaid() {
    const res = await fetch("/api/admin/paid-orders").catch(() => null)
    const d = await res?.json().catch(() => null)
    if (res?.ok && d) { setPlacements(d.placements ?? []); setActivity(d.activity ?? []) }
    else { setPlacements([]); setActivity([]) }
  }
  useEffect(() => { load(1, true); loadPaid() }, [])

  const all = pages.flat()
  const donations = all.filter((d) => (!onlyMsg || d.message.trim()) && hit(q, d.donator, d.username, d.message, d.amount, d.orderCode, kindName(d.orderKind)))
  const withMsg = all.filter((d) => d.message.trim()).length
  // Purchases = paid orders on our side, matched to donations by the order code.
  const purchases = (activity ?? []).filter((a) => hit(q, a.guest, a.code, a.sofrehName, kindName(a.kind), a.amount, STATUS[a.status] ?? a.status))

  const sofrehGroups = new Map<string, { id: string; name: string; username?: string | null; deleted: boolean; count: number; gifts: number; kinds: Record<string, number>; guests: string[]; lastAt: number }>()
  for (const p of placements ?? []) {
    const g = sofrehGroups.get(p.sofrehId) ?? { id: p.sofrehId, name: p.sofrehName, username: p.username, deleted: p.deleted, count: 0, gifts: 0, kinds: {}, guests: [], lastAt: 0 }
    if (p.gift) g.gifts++
    g.count++; g.kinds[p.kind] = (g.kinds[p.kind] ?? 0) + 1
    const who = p.guest || "بی‌نام"
    if (!g.guests.includes(who)) g.guests.push(who)
    g.lastAt = Math.max(g.lastAt, p.createdAt)
    sofrehGroups.set(p.sofrehId, g)
  }
  const sofrehRows = [...sofrehGroups.values()].sort((a, b) => b.count - a.count || b.lastAt - a.lastAt)
    .filter((g) => hit(q, g.name, g.username, g.guests.join(" "), Object.keys(g.kinds).map(kindName).join(" ")))
  const placedRows = (placements ?? []).filter((p) => hit(q, p.guest, p.sofrehName, p.username, kindName(p.kind), p.orderCode, p.amount))

  const placeholder = tab === "donations" ? "جست‌وجو: اسم دونیت‌کننده، پیام، کد سفارش، مبلغ…" : tab === "sofrehs" ? "جست‌وجو: اسم سفره، نام کاربری، اسم کسی که گذاشته…" : "جست‌وجو: اسم، سفره، چیدنی، کد سفارش…"

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1 rounded-2xl border bg-card p-1" role="tablist" aria-label="بخش‌های دونیت‌ها">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={"rounded-xl px-3 py-2 text-sm transition " + (tab === k ? "bg-primary font-bold text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
            {label}
          </button>
        ))}
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input id="donations-search" aria-label="جست‌وجو" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={placeholder} className="h-11 ps-9" />
      </div>

      {tab === "donations" && (
        <>
          <SectionCard title="دونیت‌های دارمت"
            description={tokenSet ? `${fa(all.length)} دونیت بارگیری شده · ${fa(withMsg)} تا پیام دارن. مستقیم از دارمت خونده می‌شه، از جدیدترین به قدیمی‌ترین.` : "دونیت‌های دریافتی دارمت همراه پیامشون."}
            action={<Button size="sm" variant="outline" disabled={busy} onClick={() => { load(1, true); loadPaid() }}><RefreshCw className="size-4" /> تازه کن</Button>}>
            {tokenSet === false ? (
              <p className="text-sm text-muted-foreground">توکن API دارمت روی سرور تنظیم نشده، برای همین لیست دونیت‌ها خونده نمی‌شه.</p>
            ) : tokenSet === null && !error ? <Spinner /> : (
              <>
                {error && <p role="alert" className="mb-2 text-sm text-destructive">{error}</p>}
                <div className="mb-2 flex flex-wrap items-center gap-1">
                  <Button size="sm" variant={onlyMsg ? "outline" : "default"} onClick={() => setOnlyMsg(false)}>همه</Button>
                  <Button size="sm" variant={onlyMsg ? "default" : "outline"} onClick={() => setOnlyMsg(true)}>فقط دارای پیام</Button>
                  {q && <span className="ms-2 text-xs text-muted-foreground">{fa(donations.length)} نتیجه</span>}
                </div>
                {donations.length === 0 ? <p className="text-sm text-muted-foreground">{q ? "دونیتی با این جست‌وجو پیدا نشد." : "دونیتی نیست."}</p> : (
                  <div className="divide-y">
                    {donations.map((d, i) => (
                      <div key={(d.id || "") + "-" + i} className="flex flex-wrap items-start gap-3 py-3 text-sm">
                        {d.orderKind && <ItemArt kind={d.orderKind as ItemKind} className="size-8 shrink-0" />}
                        <span className="min-w-0 flex-1">
                          <span className="block font-bold">{d.donator}{d.username && <span dir="ltr" className="ms-2 text-xs font-normal text-muted-foreground">@{d.username}</span>}</span>
                          {d.message.trim()
                            ? <span className="mt-1 block whitespace-pre-wrap break-words rounded-lg bg-muted/40 px-2 py-1.5">{d.message}</span>
                            : <span className="mt-1 block text-xs text-muted-foreground">بدون پیام</span>}
                          <span className="mt-1 block text-xs text-muted-foreground">{d.timestamp ? new Date(d.timestamp * 1000).toLocaleString("fa-IR") : ""}</span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <span className="font-bold">{fa(d.amount)}</span>
                          {d.orderCode && <Badge variant={d.orderStatus ? "default" : "outline"}><span dir="ltr" className="font-mono">{d.orderCode}</span></Badge>}
                          {d.orderStatus && <span className="text-xs text-muted-foreground">{kindName(d.orderKind)} · {STATUS[d.orderStatus] ?? d.orderStatus}</span>}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {hasMore && <div className="pt-3 text-center"><Button size="sm" variant="outline" disabled={busy} onClick={() => load(page + 1)}>دونیت‌های قدیمی‌تر</Button></div>}
              </>
            )}
          </SectionCard>
          {q && (
            <SectionCard title="خریدهای چیدنی پولی" description={`${fa(purchases.length)} سفارش با این جست‌وجو (از سفارش‌های سایت، با کد سفارش به دونیت وصل می‌شن).`}>
              {activity == null ? <Spinner /> : purchases.length === 0 ? <p className="text-sm text-muted-foreground">سفارشی با این جست‌وجو پیدا نشد.</p> : (
                <div className="divide-y">
                  {purchases.slice(0, 50).map((a) => (
                    <div key={a.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                      <ItemArt kind={a.kind as ItemKind} className="size-8" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold">{a.guest ? (a.placed ? a.guest : `${a.guest} (اسم قبلی همین مهمون)`) : "هنوز اسم ننوشته"}</span>
                        <span className="block text-xs text-muted-foreground">{kindName(a.kind)} · روی: <a href={"/s/" + a.sofrehId} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">{a.sofrehName || "سفره"}</a> · <span dir="ltr" className="font-mono">{a.code}</span> · {fa(a.amount)} تومان</span>
                        <span className="block text-xs text-muted-foreground">{new Date(a.createdAt).toLocaleString("fa-IR")}</span>
                      </span>
                      <Badge variant={a.payClickedAt ? "default" : "outline"}>{a.payClickedAt ? "دکمه پرداخت رو زده" : "دکمه پرداخت رو نزده"}</Badge>
                      <Badge variant={a.status === "verified" || a.status === "used" ? "success" : "outline"}>{STATUS[a.status] ?? a.status}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          )}
        </>
      )}

      {tab === "sofrehs" && (
        <SectionCard title="سفره‌هایی که چیدنی پولی روشون گذاشته شده" description={placements ? `${fa(sofrehRows.length)} سفره${q ? " با این جست‌وجو" : ""}` : undefined}>
          {placements == null ? <Spinner /> : sofrehRows.length === 0 ? <p className="text-sm text-muted-foreground">{q ? "سفره‌ای با این جست‌وجو پیدا نشد." : "هنوز روی هیچ سفره‌ای چیدنی پولی گذاشته نشده."}</p> : (
            <div className="divide-y">
              {sofrehRows.map((g) => (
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
            </div>
          )}
        </SectionCard>
      )}

      {tab === "placed" && (
        <SectionCard title="چیدنی‌های پولی که گذاشته شده" description={placements ? `${fa(placedRows.length)} چیدنی${q ? " با این جست‌وجو" : ""}، هر کدوم با اسم کسی که گذاشته و سفره‌اش.` : undefined}>
          {placements == null ? <Spinner /> : placedRows.length === 0 ? <p className="text-sm text-muted-foreground">{q ? "چیدنی‌ای با این جست‌وجو پیدا نشد." : "هنوز چیدنی پولی گذاشته نشده."}</p> : (
            <div className="divide-y">
              {placedRows.map((p) => (
                <div key={p.itemId} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                  <ItemArt kind={p.kind as ItemKind} className="size-8" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{p.guest || "بی‌نام"}</span>
                    <span className="block text-xs text-muted-foreground">{kindName(p.kind)} · روی: <a href={"/s/" + p.sofrehId} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">{p.sofrehName}</a>{p.orderCode && <> · <span dir="ltr" className="font-mono">{p.orderCode}</span></>}{p.amount ? ` · ${fa(p.amount)} تومان` : ""}</span>
                    <span className="block text-xs text-muted-foreground">{new Date(p.createdAt).toLocaleString("fa-IR")}</span>
                  </span>
                  {p.gift && <Badge variant="secondary">هدیه با لینک</Badge>}
                  {p.reported && <Badge variant="destructive">گزارش‌شده</Badge>}
                  {p.deleted && <Badge variant="destructive">سفره حذف‌شده</Badge>}
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}
    </div>
  )
}
