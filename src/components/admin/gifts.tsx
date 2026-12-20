"use client"
import { useAdminList } from "./use-admin-list"
import { useState } from "react"
import { Gift } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { ItemArt } from "./item-art"
import { fa } from "@/lib/format"
import { ITEMS, PAID_ITEMS, type ItemKind } from "@/lib/catalog"
import { SectionCard } from "@/components/admin/primitives"

type GiftLink = { id: string; token: string; kind: string; note: string; createdAt: number; status: "open" | "used" | "revoked" | "expired"; orderId?: string; expiresAt?: number; usedAt?: number; placedGuest?: string; sofrehId?: string; sofrehName?: string; itemGone?: boolean }

const GIFT_STATUS: Record<GiftLink["status"], string> = { open: "استفاده‌نشده", used: "استفاده شده", revoked: "لغوشده", expired: "منقضی‌شده" }
const giftName = (kind: string) => kind === "snow" ? "برف روی سفره ❄️" : kind === "cat" ? "گربهٔ پشمالو 🐱" : (ITEMS[kind as ItemKind] ?? kind)
const GiftArt = ({ kind, className }: { kind: string; className?: string }) => kind === "snow" || kind === "cat"
  ? <span className={"grid place-items-center text-2xl " + (className ?? "")} aria-hidden>{kind === "snow" ? "❄️" : "🐱"}</span>
  : <ItemArt kind={kind as ItemKind} className={className} />

function GiftLinks({ list, onChange }: { list: GiftLink[] | null; onChange: (g: GiftLink[]) => void }) {
  const [kind, setKind] = useState<string>("chocolate")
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
    <SectionCard title="هدیه با لینک" description="یه چیدنی پولی یا آراستنی رو هدیه بده. هر لینک فقط یه بار کار می‌کنه؛ گیرنده چیدنی رو روی سفره‌ای که دوست داره می‌ذاره یا آراستنی رو روی سفره خودش روشن می‌کنه.">
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid w-full grid-cols-3 gap-2 sm:grid-cols-6 xl:grid-cols-3">
          {(Object.keys(PAID_ITEMS) as ItemKind[]).map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
              className={"flex flex-col items-center gap-1 rounded-xl border px-3 py-2 text-xs " + (kind === k ? "border-primary bg-primary/10 font-bold" : "bg-muted/30")}>
              <ItemArt kind={k} className="size-9" />
              {ITEMS[k]}
            </button>
          ))}
          <button type="button" onClick={() => setKind("snow")} aria-pressed={kind === "snow"}
            className={"flex flex-col items-center gap-1 rounded-xl border px-3 py-2 text-xs " + (kind === "snow" ? "border-primary bg-primary/10 font-bold" : "bg-muted/30")}>
            <span className="grid size-9 place-items-center text-2xl" aria-hidden>❄️</span>
            برف روی سفره
          </button>
          <button type="button" onClick={() => setKind("cat")} aria-pressed={kind === "cat"}
            className={"flex flex-col items-center gap-1 rounded-xl border px-3 py-2 text-xs " + (kind === "cat" ? "border-primary bg-primary/10 font-bold" : "bg-muted/30")}>
            <span className="grid size-9 place-items-center text-2xl" aria-hidden>🐱</span>
            گربهٔ پشمالو
          </button>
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
          <p className="font-bold">لینک هدیهٔ {giftName(fresh.kind)} آماده‌ست:</p>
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
                <GiftArt kind={g.kind} className="size-8" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{giftName(g.kind)}{g.note && <span className="font-normal text-muted-foreground"> · یادداشت: {g.note}</span>}</span>
                  <span className="block text-xs text-muted-foreground">{new Date(g.createdAt).toLocaleString("fa-IR")}
                    {g.status === "used" && <> · {(g.kind === "snow" || g.kind === "cat") ? "فعال شد روی:" : "گذاشت: " + (g.placedGuest || "بی‌نام") + " · روی:"} <a href={"/s/" + g.sofrehId} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">{g.sofrehName || "سفره"}</a>{g.itemGone && " (از سفره حذف شده)"}</>}
                  </span>
                  {g.status === "open" && g.token && <span dir="ltr" className="block truncate text-left font-mono text-xs text-muted-foreground">{linkOf(g)}</span>}{g.orderId && <span className="block text-xs text-muted-foreground">لینک گیفت خرید</span>}
                </span>
                <Badge variant={g.status === "used" ? "success" : "outline"}>{GIFT_STATUS[g.status]}</Badge>
                {g.status === "open" && g.token && <Button size="sm" variant="outline" onClick={() => copy(g)}>{copied === g.id ? "کپی شد" : "کپی لینک"}</Button>}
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

type Campaign = { id: string; code: string; title: string; createdAt: number; closed: boolean; total: number; claimed: number; remaining: number; kinds: Record<string, number> }

function GroupGifts() {
  const { list, setList, failed, retry } = useAdminList<Campaign>("/api/admin/group-gifts", "campaigns")
  const [title, setTitle] = useState("")
  const [counts, setCounts] = useState<Record<string, number>>({ chocolate: 2, flowerpot: 2, pinecone: 2 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [copied, setCopied] = useState<string | null>(null)
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  const linkOf = (c: Campaign) => window.location.origin + "/group-gift/" + c.code
  async function create() {
    setBusy(true); setError("")
    const r = await fetch("/api/admin/group-gifts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, items: counts }) }).catch(() => null)
    const d = await r?.json().catch(() => null); setBusy(false)
    if (!r?.ok) return setError(d?.error ?? "ساخته نشد.")
    setList(d.campaigns ?? []); setTitle("")
  }
  async function close(c: Campaign) {
    if (!confirm("این هدیه گروهی بسته بشه؟")) return
    const r = await fetch("/api/admin/group-gifts/" + c.id + "/close", { method: "POST" }).catch(() => null)
    const d = await r?.json().catch(() => null)
    if (!r?.ok) return setError(d?.error ?? "بسته نشد.")
    setList(d.campaigns ?? [])
  }
  return <SectionCard title="هدیه گروهی" description="یه صفحه بساز با چند تا هدیه؛ چیدنی پولی یا آراستنی. هر کی واردش بشه و دکمه رو بزنه، یکی شانسی گیرش میاد و لینک گیفت می‌گیره. هر نفر فقط یکی.">
    <div className="space-y-3">
      <Input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="عنوان، مثلاً هدیه شب یلدا" />
      <div className="grid gap-2 sm:grid-cols-2">{(Object.keys(PAID_ITEMS) as ItemKind[]).map((k) => <label key={k} className="flex items-center gap-2 rounded-xl border bg-muted/30 px-3 py-2 text-xs"><ItemArt kind={k} className="size-8" /><span className="flex-1">{ITEMS[k]}</span><Input type="number" min={0} max={100} value={counts[k] ?? 0} onChange={(e) => setCounts({ ...counts, [k]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} className="w-16 shrink-0" /></label>)}
      <label className="flex items-center gap-2 rounded-xl border bg-muted/30 px-3 py-2 text-xs"><span className="grid size-8 place-items-center text-2xl" aria-hidden>❄️</span><span className="flex-1">برف روی سفره</span><Input type="number" min={0} max={100} value={counts.snow ?? 0} onChange={(e) => setCounts({ ...counts, snow: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} className="w-16 shrink-0" /></label>
      <label className="flex items-center gap-2 rounded-xl border bg-muted/30 px-3 py-2 text-xs"><span className="grid size-8 place-items-center text-2xl" aria-hidden>🐱</span><span className="flex-1">گربهٔ پشمالو</span><Input type="number" min={0} max={100} value={counts.cat ?? 0} onChange={(e) => setCounts({ ...counts, cat: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} className="w-16 shrink-0" /></label></div>
      <div className="flex items-center gap-2"><Button disabled={busy || total === 0} onClick={create}><Gift className="size-4" /> ساخت هدیه گروهی ({fa(total)} تا)</Button>{error && <span role="alert" className="text-sm text-destructive">{error}</span>}</div>
    </div>
    <div className="mt-4 border-t pt-2">{failed ? <Button variant="outline" onClick={retry}>تلاش دوباره برای دریافت گروه‌ها</Button> : list == null ? <Spinner /> : list.length === 0 ? <p className="py-2 text-sm text-muted-foreground">هنوز هدیه گروهی نساختی.</p> : <div className="divide-y">{list.map((c) => <div key={c.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
      <span className="min-w-0 flex-1"><span className="block truncate font-bold">{c.title || "هدیه گروهی"}</span>
      <span className="block text-xs text-muted-foreground">{fa(c.claimed)} از {fa(c.total)} گرفته شده · {fa(c.remaining)} مونده · {Object.entries(c.kinds).map(([k, n]) => giftName(k) + " " + fa(n)).join("، ")}</span>
      <span dir="ltr" className="block truncate text-left font-mono text-xs text-muted-foreground">{linkOf(c)}</span></span>
      <Badge variant={c.closed || c.remaining === 0 ? "outline" : "success"}>{c.closed ? "بسته" : c.remaining === 0 ? "تموم شده" : "باز"}</Badge>
      <Button size="sm" variant="outline" onClick={async () => { await navigator.clipboard.writeText(linkOf(c)); setCopied(c.id); setTimeout(() => setCopied(null), 2000) }}>{copied === c.id ? "کپی شد" : "کپی لینک"}</Button>
      {!c.closed && c.remaining > 0 && <Button size="sm" variant="ghost" onClick={() => close(c)}>بستن</Button>}
    </div>)}</div>}</div>
  </SectionCard>
}

export function GiftsPage() {
  const { list: gifts, setList: setGifts, failed, retry } = useAdminList<GiftLink>("/api/admin/gifts", "gifts")
  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <GroupGifts />
      {failed ? <Button variant="outline" onClick={retry}>تلاش دوباره برای دریافت هدیه‌ها</Button> : <GiftLinks list={gifts} onChange={setGifts} />}
    </div>
  )
}
