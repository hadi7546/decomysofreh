"use client"

import { ArrowRightIcon, PlusIcon, SendIcon } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { SenderContactMessage } from "@/lib/types"
import { cn } from "@/lib/utils"

const whenFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Tehran",
})

// Support tickets, chat style: open a ticket, see your tickets in the
// same page, and keep talking inside each one. Identity is the contact
// cookie the server already sets; the list only ever shows your own.
export function ContactForm({ messages = [] }: { messages?: SenderContactMessage[] }) {
  const [tickets, setTickets] = useState<SenderContactMessage[]>(messages)
  const [openId, setOpenId] = useState<string | null>(null)
  const [composing, setComposing] = useState(false)
  const [contact, setContact] = useState("")
  const [message, setMessage] = useState("")
  const [website, setWebsite] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [blocked, setBlocked] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch("/api/tickets", { cache: "no-store" }).catch(() => null)
    const data = await res?.json().catch(() => null)
    if (res?.ok && Array.isArray(data?.tickets)) {
      setTickets(data.tickets)
      setBlocked(data.blocked === true)
    }
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 20000)
    return () => clearInterval(t)
  }, [load])

  async function submitNew(e: React.FormEvent<HTMLFormElement>) {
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
    setContact("")
    setMessage("")
    setComposing(false)
    await load()
    if (data?.id) setOpenId(data.id)
  }

  const open = tickets.find((t) => t.id === openId) ?? null

  return (
    <section className="text-right">
      <h1 className="text-2xl font-extrabold">ارتباط</h1>
      <p className="mt-1 text-sm text-muted-foreground">اگه حرفی، پیشنهادی یا مشکلی داری، یه تیکت باز کن و همین‌جا جوابش رو بگیر.</p>
      <a href="/daramet-ticket" className="mt-4 block rounded-2xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm font-bold">
        پرداخت دارمت انجام شده و چیدنی باز نشده؟ فقط ایمیلت رو اینجا بزن
      </a>

      {blocked && !open && (
        <p className="mt-5 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          دسترسی باز کردن تیکت برای تو بسته شده. تیکت‌های قبلی‌ت رو می‌تونی همین‌جا ببینی.
        </p>
      )}

      {open ? (
        <TicketChat ticket={open} onBack={() => setOpenId(null)} onSent={load} />
      ) : !blocked && (composing || tickets.length === 0) ? (
        <form onSubmit={submitNew} className="stagger mt-5 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="contact-way">نام شما</Label>
            <Input
              id="contact-way"
              dir="auto"
              maxLength={100}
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
            باز کردن تیکت
          </Button>
          {tickets.length > 0 && (
            <Button type="button" variant="ghost" size="lg" className="w-full" onClick={() => setComposing(false)}>
              برگشت به تیکت‌هام
            </Button>
          )}
        </form>
      ) : null}

      {!open && tickets.length > 0 && (
        <div className="mt-7 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-base font-bold">تیکت‌های تو</h3>
            {!composing && !blocked && (
              <Button type="button" size="sm" variant="outline" onClick={() => setComposing(true)}>
                <PlusIcon />
                تیکت تازه
              </Button>
            )}
          </div>
          {tickets.map((t) => {
            const last = t.thread?.[t.thread.length - 1]
            const answered = last?.sender === "admin"
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setOpenId(t.id)}
                className="block w-full rounded-2xl border bg-card p-4 text-start transition hover:bg-muted/60"
              >
                <span className="flex items-center justify-between gap-3">
                  <span className="line-clamp-1 min-w-0 flex-1 text-[15px] font-bold">{t.message}</span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                      answered ? "border-gold/40 bg-gold/10 text-gold" : "border-border bg-muted/60 text-muted-foreground",
                    )}
                  >
                    {t.closed ? "بسته شده" : answered ? "جواب اومده" : "منتظر جواب"}
                  </span>
                </span>
                {last && <span className="mt-1.5 line-clamp-1 block text-sm text-muted-foreground">{last.sender === "admin" ? "هادی: " : "تو: "}{last.message}</span>}
                <span className="mt-1.5 block text-xs text-muted-foreground">{whenFmt.format(last?.created_at ?? t.created_at)}</span>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}

function TicketChat({ ticket, onBack, onSent }: { ticket: SenderContactMessage; onBack: () => void; onSent: () => Promise<void> }) {
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [blocked, setBlocked] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const thread = ticket.thread ?? []

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" })
  }, [thread.length])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    const text = draft.trim()
    if (!text || busy) return
    setBusy(true)
    setError("")
    const res = await fetch("/api/tickets/" + ticket.id + "/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok) return setError(data?.error ?? "فرستاده نشد، دوباره امتحان کن.")
    setDraft("")
    await onSent()
  }

  return (
    <div className="fade-up mt-5 overflow-hidden rounded-2xl border bg-card">
      <div className="flex items-center gap-2 border-b border-border/60 px-3 py-2.5">
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          <ArrowRightIcon />
          تیکت‌هام
        </Button>
        <p className="line-clamp-1 min-w-0 flex-1 text-sm font-bold">{ticket.message}</p>
      </div>
      <div className="max-h-[26rem] space-y-2.5 overflow-y-auto px-3.5 py-4">
        {thread.map((m) => (
          <div key={m.id} className={cn("flex", m.sender === "user" ? "justify-start" : "justify-end")}>
            <div
              className={cn(
                "max-w-[85%] rounded-2xl px-3.5 py-2.5",
                m.sender === "user" ? "rounded-br-md bg-muted" : "rounded-bl-md border border-gold/40 bg-gold/10",
              )}
            >
              {m.sender === "admin" && <p className="mb-1 text-xs font-bold text-gold">هادی</p>}
              <p className="text-[15px] leading-7 whitespace-pre-wrap">{m.message}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{whenFmt.format(m.created_at)}</p>
            </div>
          </div>
        ))}
        {!ticket.closed && thread[thread.length - 1]?.sender === "user" && <p className="pt-1 text-center text-xs text-muted-foreground">هنوز جوابی نیومده.</p>}
        <div ref={endRef} />
      </div>
      {ticket.closed ? (
        <p className="border-t border-border/60 px-3.5 py-3 text-center text-sm text-muted-foreground">این مکالمه بسته شده و نمی‌شه توش پیام فرستاد.</p>
      ) : (
      <form onSubmit={send} className="flex items-end gap-2 border-t border-border/60 p-3">
        <Textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={1000}
          rows={1}
          placeholder="پیامت رو بنویس…"
          aria-label="پیام تازه توی همین تیکت"
          className="max-h-28 min-h-11 flex-1 resize-none text-base"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              void send(e)
            }
          }}
        />
        <Button type="submit" size="lg" loading={busy} disabled={!draft.trim()} aria-label="فرستادن">
          <SendIcon className="-scale-x-100" />
        </Button>
      </form>
      )}
      {error && <p className="px-3.5 pb-3 text-sm text-destructive">{error}</p>}
    </div>
  )
}
