"use client"
import { useEffect, useState } from "react"
import { Gift } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { ItemArt } from "@/components/art/items"
import { fa } from "@/lib/format"
import { ITEMS, PAID_ITEMS, type ItemKind } from "@/lib/catalog"
import { SectionCard } from "@/components/admin/primitives"

type GiftLink = { id: string; token: string; kind: string; note: string; createdAt: number; status: "open" | "used" | "revoked" | "expired"; orderId?: string; expiresAt?: number; usedAt?: number; placedGuest?: string; sofrehId?: string; sofrehName?: string; itemGone?: boolean }

const GIFT_STATUS: Record<GiftLink["status"], string> = { open: "استفاده‌نشده", used: "چیده شده", revoked: "لغوشده", expired: "منقضی‌شده" }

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
                  {g.status === "open" && g.token && <span dir="ltr" className="block truncate text-left font-mono text-xs text-muted-foreground">{linkOf(g)}</span>}{g.orderId && <span className="block text-xs text-muted-foreground">لینک گیفت خرید دارمت پلاس</span>}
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

export function GiftsPage() {
  const [gifts, setGifts] = useState<GiftLink[] | null>(null)
  useEffect(() => {
    let stop = false
    fetch("/api/admin/gifts")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => !stop && setGifts(d?.gifts ?? []))
      .catch(() => !stop && setGifts([]))
    return () => { stop = true }
  }, [])
  return <GiftLinks list={gifts} onChange={setGifts} />
}
