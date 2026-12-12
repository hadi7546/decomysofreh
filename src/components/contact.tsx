"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { SenderContactMessage } from "@/lib/types"

const whenFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Tehran",
})

export function ContactForm({ messages = [] }: { messages?: SenderContactMessage[] }) {
  const router = useRouter()
  const [contact, setContact] = useState("")
  const [message, setMessage] = useState("")
  const [website, setWebsite] = useState("")
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState("")

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError("")
    const res = await fetch("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contact, message, website }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok) return setError(data?.error ?? "اینترنت قطع شد، دوباره امتحان کن.")
    setSent(true)
    setContact("")
    setMessage("")
    router.refresh()
  }

  return (
    <section className="mt-12 border-t border-border/60 pt-8 text-right">
      <h2 className="text-xl font-bold">ارتباط</h2>
      <p className="mt-1 text-sm text-muted-foreground">اگه حرفی، پیشنهادی یا مشکلی داری، اینجا بنویس.</p>
      {sent ? (
        <div className="fade-up mt-5 space-y-3">
          <p className="text-[15px] text-foreground/90">پیامت رسید. ممنون.</p>
          <Button variant="link" className="px-0 text-muted-foreground" onClick={() => setSent(false)}>
            یه پیام دیگه
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="stagger mt-5 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="contact-way">راه ارتباطی</Label>
            <Input
              id="contact-way"
              dir="auto"
              maxLength={100}
              placeholder="ترجیحاً آیدی تلگرام"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              className="h-11 text-base"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="contact-message">پیام</Label>
            <Textarea id="contact-message" required maxLength={1000} rows={5} value={message} onChange={(e) => setMessage(e.target.value)} className="text-base" />
          </div>
          <input tabIndex={-1} autoComplete="off" aria-hidden value={website} onChange={(e) => setWebsite(e.target.value)} className="absolute h-0 w-0 opacity-0" />
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" size="xl" className="w-full" loading={busy}>
            فرستادن پیام
          </Button>
        </form>
      )}

      {messages.length > 0 && (
        <div className="mt-9 space-y-3">
          <h3 className="text-base font-bold">پیام‌های تو</h3>
          {messages.map((item) => (
            <article key={item.id} className="rounded-2xl border bg-card p-4">
              <p className="text-xs text-muted-foreground">{whenFmt.format(item.created_at)}</p>
              <p className="mt-2 text-[15px] leading-7 whitespace-pre-wrap">{item.message}</p>
              {item.reply ? (
                <div className="mt-4 rounded-xl border border-gold/40 bg-gold/5 p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-bold text-gold">جواب هادی</p>
                    {item.reply_at && <p className="text-xs text-muted-foreground">{whenFmt.format(item.reply_at)}</p>}
                  </div>
                  <p className="mt-2 text-[15px] leading-7 whitespace-pre-wrap">{item.reply}</p>
                </div>
              ) : (
                <p className="mt-4 text-sm text-muted-foreground">هنوز جوابی نیومده.</p>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
