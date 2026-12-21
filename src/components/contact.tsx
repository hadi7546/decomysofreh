"use client"

import { useVisiblePoll } from "@/hooks/use-visible-poll"

import { CheckIcon, ChevronDownIcon, CopyIcon } from "lucide-react"
import { useCallback, useRef, useState } from "react"

import { ItemArt } from "@/components/art/items"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ITEMS, type ItemKind } from "@/lib/catalog"
import { cn } from "@/lib/utils"

const whenFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Tehran",
})

// Support tickets are closed. The contact page now contains only the
// sales/purchase registration flow; existing ticket data remains in
// the admin panel and is not deleted.
export function ContactForm() {
  return (
    <section className="text-right">
      <h1 className="text-2xl font-extrabold">ثبت خرید</h1>
      <p className="mt-1 text-sm text-muted-foreground">تیکت پشتیبانی بسته شده؛ اینجا فقط خرید چیدنی خاص رو می‌تونی ثبت کنی.</p>
      <PurchaseSection />
    </section>
  )
}

type PurchaseItem = { kind: ItemKind; name: string; price: number }
type PurchaseClaim = {
  id: string
  name?: string
  email: string
  note?: string
  amount?: number
  kind?: ItemKind
  status: string
  createdAt: number
  giftLink?: string
}

const FALLBACK_PURCHASE_ITEMS: PurchaseItem[] = [
  { kind: "chocolate", name: ITEMS.chocolate, price: 50000 },
  { kind: "flowerpot", name: ITEMS.flowerpot, price: 75000 },
  { kind: "pinecone", name: ITEMS.pinecone, price: 100000 },
  { kind: "beetroot", name: ITEMS.beetroot, price: 50000 },
  { kind: "teaglass", name: ITEMS.teaglass, price: 75000 },
  { kind: "tangerine", name: ITEMS.tangerine, price: 50000 },
]

const CLAIM_STATUS: Record<string, string> = {
  pending: "منتظر بررسی",
  approved: "تأیید شد",
  rejected: "تأیید نشد",
}

// ثبت خرید جدید: buyer picks the paid item they bought; the claim
// lands in the admin verify queue and, once approved, the one-time
// placing link shows up here for the same browser.
function PurchaseSection() {
  const [open, setOpen] = useState(true)
  const [items, setItems] = useState<PurchaseItem[]>(FALLBACK_PURCHASE_ITEMS)
  const [claims, setClaims] = useState<PurchaseClaim[]>([])
  const [kind, setKind] = useState<ItemKind | "">("")
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [note, setNote] = useState("")
  const [website, setWebsite] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState("")
  const [copied, setCopied] = useState("")
  const toggled = useRef(false)

  const load = useCallback(async (signal?: AbortSignal) => {
    const res = await fetch("/api/purchase-claims", { signal, cache: "no-store" }).catch(() => null)
    const data = await res?.json().catch(() => null)
    if (!signal?.aborted && res?.ok) {
      if (Array.isArray(data?.items) && data.items.length > 0) setItems(data.items)
      if (Array.isArray(data?.claims)) {
        setClaims(data.claims)
        // Someone with a registered purchase should see its status and
        // gift link without hunting; everyone else gets one small row.
        if (data.claims.length > 0 && !toggled.current) setOpen(true)
      }
    }
  }, [])

  useVisiblePoll("purchase-claims", 20000, load)

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!kind) return setError("چیدنی‌ای که خریدی رو انتخاب کن.")
    setBusy(true)
    setError("")
    setDone("")
    const res = await fetch("/api/purchase-claims", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, kind, note, website }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok) return setError(data?.error ?? "اینترنت قطع شد، دوباره امتحان کن.")
    setDone(
      data?.duplicate
        ? "این خرید قبلاً ثبت شده و منتظر بررسیه."
        : "خریدت ثبت شد. بعد از بررسی، لینک چیدنش همین‌جا میاد.",
    )
    setNote("")
    await load()
  }

  return (
    <section className="mt-4 rounded-2xl border border-gold/30 bg-card">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          toggled.current = true
          setOpen((v) => !v)
        }}
        className="flex w-full items-center gap-2 px-4 py-3 text-start"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-extrabold">ثبت خرید جدید</span>
          {!open && <span className="block truncate text-xs text-muted-foreground">چیدنی خاص خریدی و خودکار تأیید نشد؟ اینجا ثبتش کن.</span>}
        </span>
        {claims.length > 0 && (
          <span className="shrink-0 rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[11px] font-medium text-gold">
            {claims.length.toLocaleString("fa-IR")} خرید
          </span>
        )}
        <ChevronDownIcon className={cn("size-5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="px-4 pb-4">
          <p className="text-[13px] leading-6 text-muted-foreground">
            چیدنی‌ای که خریدی رو انتخاب کن؛ بعد از تأیید، لینک چیدنش همین‌جا میاد.
          </p>

      <form onSubmit={submit} className="mt-3 space-y-3">
        <div className="space-y-2">
          <Label>چیدنی‌ای که خریدی</Label>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="چیدنی‌ای که خریدی">
            {items.map((it) => (
              <button
                key={it.kind}
                type="button"
                role="radio"
                aria-checked={kind === it.kind}
                onClick={() => setKind(it.kind)}
                className={cn(
                  "flex flex-col items-center gap-0.5 rounded-xl border px-1.5 py-2 text-center transition",
                  kind === it.kind ? "border-gold bg-gold/10 ring-2 ring-gold/40" : "border-border bg-background hover:bg-muted/60",
                )}
              >
                <ItemArt kind={it.kind} className="size-10" />
                <span className="text-[13px] font-bold">{it.name}</span>
                <span className="text-xs text-muted-foreground">{it.price.toLocaleString("fa-IR")} تومان</span>
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="purchase-name">نام شما</Label>
            <Input id="purchase-name" required maxLength={100} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="h-10 text-base" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="purchase-email">ایمیل خرید</Label>
            <Input id="purchase-email" type="email" dir="ltr" required maxLength={254} autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className="h-10 text-base" />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="purchase-note">توضیح پرداخت (اختیاری)</Label>
          <Textarea
            id="purchase-note"
            maxLength={500}
            rows={2}
            placeholder="مثلاً کد پرداخت، مبلغ و ساعت پرداخت رو بنویس تا راحت‌تر پیداش کنیم."
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="text-base"
          />
        </div>
        <input tabIndex={-1} autoComplete="off" aria-hidden value={website} onChange={(e) => setWebsite(e.target.value)} className="absolute h-0 w-0 opacity-0" />
        {error && <p className="text-sm text-destructive">{error}</p>}
        {done && <p className="rounded-2xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm">{done}</p>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          ثبت خرید
        </Button>
      </form>

      {claims.length > 0 && (
        <div className="mt-4 space-y-3 border-t border-border/60 pt-4">
          <h3 className="text-base font-bold">خریدهای ثبت‌شده‌ی تو</h3>
          {claims.map((c) => {
            const link = c.giftLink ? window.location.origin + c.giftLink : ""
            return (
              <div key={c.id} className="rounded-2xl border bg-background p-4">
                <div className="flex items-center gap-3">
                  {c.kind && <ItemArt kind={c.kind} className="size-11 shrink-0" />}
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{c.kind ? (ITEMS[c.kind] ?? c.kind) : "چیدنی خاص"}</p>
                    <p className="text-xs text-muted-foreground">
                      {whenFmt.format(c.createdAt)}
                      {c.amount ? ` · ${c.amount.toLocaleString("fa-IR")} تومان` : ""}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                      c.status === "approved"
                        ? "border-gold/40 bg-gold/10 text-gold"
                        : c.status === "rejected"
                          ? "border-destructive/40 bg-destructive/10 text-destructive"
                          : "border-border bg-muted/60 text-muted-foreground",
                    )}
                  >
                    {CLAIM_STATUS[c.status] ?? c.status}
                  </span>
                </div>
                {c.status === "pending" && <p className="mt-2 text-sm text-muted-foreground">منتظر بررسیه؛ بعد از تأیید لینک چیدنش همین‌جا میاد.</p>}
                {c.status === "rejected" && <p className="mt-2 text-sm text-muted-foreground">پرداخت این خرید پیدا نشد. اگه اشتباه شده، خرید رو با توضیح کامل‌تر دوباره ثبت کن.</p>}
                {c.status === "approved" && link && (
                  <div className="mt-3 space-y-2">
                    <p className="text-sm">تأیید شد. با این لینک می‌تونی چیدنی رو روی سفره بذاری:</p>
                    <div className="flex gap-2">
                      <Button size="lg" className="flex-1" render={<a href={link} />}>
                        چیدن روی سفره
                      </Button>
                      <Button
                        type="button"
                        size="lg"
                        variant="outline"
                        className="flex-1"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(link)
                            setCopied(c.id)
                            setTimeout(() => setCopied(""), 2000)
                          } catch {
                            setError("کپی نشد؛ لینک رو دستی انتخاب کن.")
                          }
                        }}
                      >
                        {copied === c.id ? <CheckIcon /> : <CopyIcon />}
                        {copied === c.id ? "کپی شد" : "کپی لینک"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
        </div>
      )}
    </section>
  )
}
