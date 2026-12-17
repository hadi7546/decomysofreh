"use client"
import { useCallback, useEffect, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { ItemArt } from "@/components/art/items"
import { ITEMS, type ItemKind } from "@/lib/catalog"
import { SectionCard } from "@/components/admin/primitives"

type Claim = {
  id: string
  email: string
  kind?: string
  sofrehId?: string
  sofrehName?: string
  orderId?: string
  status: "pending" | "approved" | "rejected"
  createdAt: number
}

const STATUS: Record<Claim["status"], string> = {
  pending: "منتظر تأیید",
  approved: "تأیید شده",
  rejected: "رد شده",
}

export function ClaimsPage() {
  const [claims, setClaims] = useState<Claim[] | null>(null)
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [importText, setImportText] = useState("")
  const [msg, setMsg] = useState("")

  const load = useCallback(() => {
    fetch("/api/admin/payment-claims")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setClaims(d?.claims ?? []))
      .catch(() => setClaims([]))
  }, [])
  useEffect(load, [load])

  async function act(id: string, action: "approve" | "reject") {
    if (action === "reject" && !confirm("این پرداخت رد بشه؟")) return
    setBusy(id)
    setError("")
    const res = await fetch("/api/admin/payment-claims", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action }),
    }).catch(() => null)
    const d = await res?.json().catch(() => null)
    setBusy("")
    if (!res?.ok) return setError(d?.error ?? "نشد، دوباره امتحان کن.")
    load()
  }

  async function importSales() {
    setBusy("import"); setMsg(""); setError("")
    const res = await fetch("/api/admin/plus-sales/import", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csv: importText }),
    }).catch(() => null)
    const d = await res?.json().catch(() => null)
    setBusy("")
    if (!res?.ok || !d?.ok) return setError(d?.error ?? "وارد نشد، دوباره امتحان کن.")
    setMsg(`${d.imported} فروش وارد شد، ${d.claimsApproved} درخواست خودکار تأیید شد.`)
    setImportText(""); load()
  }

  const pending = (claims ?? []).filter((c) => c.status === "pending").length
  return (
    <SectionCard
      title="تأیید پرداخت"
      description="خریدار برگشته و فقط ایمیلش رو داده. تو دارمت چکش کن؛ بود تأیید کن تا هدیه‌ش باز بشه، نبود ردش کن."
    >
      {error && <p role="alert" className="mb-2 text-sm text-destructive">{error}</p>}
      <div className="mb-4 space-y-2 rounded-lg border p-3">
        <p className="text-sm font-bold">وارد کردن فروش‌های دارمت پلاس</p>
        <p className="text-xs text-muted-foreground">هر خط: مرجع خرید،ایمیل خریدار،مبلغ تومان،چیدنی،شناسه محصول — درخواست‌های هم‌ایمیل خودکار تأیید می‌شن.</p>
        <textarea dir="ltr" value={importText} onChange={(e) => setImportText(e.target.value)} rows={3}
          placeholder={"SALE1,sara@example.com,50000,chocolate,EJK-827"}
          className="w-full rounded-md border bg-background p-2 text-left font-mono text-xs" />
        <Button size="sm" disabled={busy === "import" || !importText.trim()} onClick={importSales}>وارد کن و خودکار تأیید کن</Button>
        {msg && <p className="text-sm">{msg}</p>}
      </div>
      {claims == null ? <Spinner /> : claims.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">هنوز درخواستی نیومده.</p>
      ) : (
        <>
          {pending > 0 && <p className="mb-2 text-sm font-bold">{pending} درخواست منتظر تأییده.</p>}
          <div className="divide-y">
            {claims.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                {c.kind && <ItemArt kind={c.kind as ItemKind} className="size-8" />}
                <span className="min-w-0 flex-1">
                  <span dir="ltr" className="block truncate text-left font-bold">{c.email}</span>
                  <span className="block text-xs text-muted-foreground">
                    {c.kind ? ITEMS[c.kind as ItemKind] ?? c.kind : "آیتم نامشخص"}
                    {c.sofrehName && <> · سفرهٔ {c.sofrehName}</>}
                    {" · "}{new Date(c.createdAt).toLocaleString("fa-IR")}
                  </span>
                </span>
                <Badge variant={c.status === "approved" ? "success" : c.status === "pending" ? "secondary" : "outline"}>
                  {STATUS[c.status]}
                </Badge>
                {c.status === "pending" && (
                  <>
                    <Button size="sm" disabled={busy === c.id} onClick={() => act(c.id, "approve")}>تأیید پرداخت</Button>
                    <Button size="sm" variant="ghost" disabled={busy === c.id} onClick={() => act(c.id, "reject")}>رد</Button>
                  </>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </SectionCard>
  )
}
