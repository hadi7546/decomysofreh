"use client"

import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

// Simple return page (Hadi, 2026-12-17): buyer came back from Daramet,
// enters ONLY their email and confirms they paid. Item/sofreh/order
// come from the link query when present. Hadi approves on the admin
// تایید پرداخت page; this page polls and hands over the gift link.
export function DarametTicketForm() {
  const [email, setEmail] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [claim, setClaim] = useState<{ id: string; token: string } | null>(null)
  const [status, setStatus] = useState<"pending" | "approved" | "rejected" | "">("")
  const [giftLink, setGiftLink] = useState("")
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  async function poll(id: string, token: string) {
    const res = await fetch(`/api/payment-claims/${id}?token=${encodeURIComponent(token)}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    if (res?.ok && data?.claim?.status) {
      setStatus(data.claim.status)
      if (data.giftLink) setGiftLink(window.location.origin + data.giftLink)
      if (data.claim.status !== "pending") return
    }
    timer.current = setTimeout(() => void poll(id, token), 5000)
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError("")
    const q = new URLSearchParams(window.location.search)
    const res = await fetch("/api/payment-claims", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: email.trim(),
        orderId: q.get("order") ?? "",
        token: q.get("token") ?? "",
        kind: q.get("kind") ?? "",
        sofrehId: q.get("sofreh") ?? "",
      }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !data?.claim) return setError(data?.error ?? "اینترنت قطع شد، دوباره امتحان کن.")
    setClaim({ id: data.claim.id, token: data.token })
    setStatus("pending")
    void poll(data.claim.id, data.token)
  }

  if (status === "approved") {
    return (
      <section className="text-right">
        <h1 className="text-2xl font-extrabold">پرداختت تأیید شد 🎁</h1>
        <p className="mt-2 text-sm leading-7 text-muted-foreground">هدیه‌ت آماده‌ست. با این لینک بچینش روی سفره:</p>
        {giftLink && (
          <a href={giftLink} className="mt-5 flex h-12 items-center justify-center rounded-xl bg-primary px-4 font-bold text-primary-foreground">
            چیدن هدیه روی سفره
          </a>
        )}
      </section>
    )
  }
  if (status === "rejected") {
    return (
      <section className="text-right">
        <h1 className="text-2xl font-extrabold">پرداختت پیدا نشد</h1>
        <p className="mt-2 text-sm leading-7 text-muted-foreground">
          این پرداخت تأیید نشد. اگه مطمئنی پرداخت کردی، از صفحه ارتباط تیکت باز کن.
        </p>
        <a href="/contact" className="mt-5 flex h-12 items-center justify-center rounded-xl bg-primary px-4 font-bold text-primary-foreground">
          باز کردن تیکت
        </a>
      </section>
    )
  }
  if (claim) {
    return (
      <section className="text-right">
        <h1 className="text-2xl font-extrabold">رسید، داریم چک می‌کنیم</h1>
        <p className="mt-2 text-sm leading-7 text-muted-foreground">
          ایمیلت ثبت شد. همین صفحه رو باز نگه دار؛ تأیید بشه هدیه‌ت همین‌جا باز می‌شه.
        </p>
        <p className="mt-4 animate-pulse text-sm font-bold text-gold">در حال بررسی پرداخت…</p>
      </section>
    )
  }

  return (
    <section className="text-right">
      <h1 className="text-2xl font-extrabold">پرداخت کردی؟</h1>
      <p className="mt-1 text-sm leading-7 text-muted-foreground">
        فقط ایمیلی که باهاش تو دارمت پرداخت کردی رو بزن و تأیید کن. همین.
      </p>
      <form onSubmit={submit} className="mt-5 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="claim-email">ایمیل</Label>
          <Input id="claim-email" required type="email" dir="ltr" maxLength={254} autoComplete="email"
            placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)}
            className="h-12 text-left text-base" />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" size="xl" className="w-full" loading={busy}>
          پرداخت کردم، تأیید کن
        </Button>
      </form>
    </section>
  )
}
