"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

export function ContactForm() {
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
            <Label htmlFor="contact-from">نام یا راه ارتباطی (اختیاری)</Label>
            <Input id="contact-from" maxLength={100} value={contact} onChange={(e) => setContact(e.target.value)} className="h-11 text-base" />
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
    </section>
  )
}
