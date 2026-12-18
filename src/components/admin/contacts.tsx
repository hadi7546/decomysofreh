"use client"

import { memo, useDeferredValue, useEffect, useMemo, useState } from "react"
import { ArrowRight, Ban, CheckCheck, ChevronLeft, Lock, LockOpen, Mail, MailOpen, Search } from "lucide-react"

import { useAdminApp } from "./app"
import { fa } from "@/lib/format"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import type { ContactMessage } from "@/lib/types"
import { cn } from "@/lib/utils"
import { relativeTime, when } from "@/components/admin/common"
import { EmptyState } from "@/components/admin/primitives"

function contactName(c: ContactMessage) {
  return c.telegram ? "@" + c.telegram : c.contact || "بی‌نام"
}

// One small box per ticket in the list; clicking it goes to the
// ticket's own admin page (/<slug>/contacts/<id>), never expands here.
const ContactCard = memo(function ContactCard({ slug, contact: c }: { slug: string; contact: ContactMessage }) {
  const name = contactName(c)
  return (
    <li>
      <a href={`/${slug}/contacts/${encodeURIComponent(c.id)}`}
        className={cn("flex items-center gap-3 px-3 py-3.5 hover:bg-muted/60 sm:px-5", !c.read && "bg-gold/5")}>
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-full font-extrabold",
          c.read ? "bg-muted text-muted-foreground" : "bg-accent text-gold")}>
          {Array.from(name.replace(/^@/, "").trim())[0] ?? "؟"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-sm">
            <span dir={c.telegram ? "ltr" : "auto"} className={cn("truncate", !c.read && "font-extrabold")}>{name}</span>
            {c.username && <span dir="ltr" className="truncate text-xs text-gold">@{c.username}</span>}
            {!c.read && <span className="size-2 shrink-0 rounded-full bg-gold" aria-label="خوانده نشده" />}
          </span>
          <span className="mt-1 block truncate text-xs text-muted-foreground">{c.thread?.at(-1)?.message || c.reply || c.message}</span>
        </span>
        <span className="flex flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
          {c.closed && <Badge variant="outline">بسته</Badge>}
          {c.blocked && <Badge variant="destructive">مسدود</Badge>}
          {c.reply && !c.closed && <Badge variant="success">پاسخ داده شده</Badge>}
          <span className="text-[11px] text-muted-foreground sm:w-24 sm:text-end" title={when(c.created_at)}>{relativeTime(c.created_at)}</span>
        </span>
        <ChevronLeft className="hidden size-4 shrink-0 text-muted-foreground sm:block" />
      </a>
    </li>
  )
})

// The ticket's own page: full chat, reply, read state and moderation.
export function ContactTicketPage({
  slug,
  contacts,
  totalContacts,
  contactId,
}: {
  slug: string
  contacts: ContactMessage[]
  totalContacts: number
  contactId: string | null
}) {
  const { updateInbox, setUnread, counts } = useAdminApp()
  // A background refresh can replace a paged list with the first page.
  // Keep the opened conversation available even when it leaves that page.
  const current = contacts.find(c => c.id === contactId)
  const [older, setOlder] = useState<ContactMessage | null>(current ?? null)
  const found = current ?? older
  const [searching, setSearching] = useState(!found)
  const [draft, setDraft] = useState("")
  const [busyReply, setBusyReply] = useState(false)
  const [busyRead, setBusyRead] = useState(false)
  const [busyModerate, setBusyModerate] = useState("")
  const [error, setError] = useState("")

  // Only direct links to older conversations need to page through history.
  useEffect(() => {
    if (found || !contactId) return
    const ctl = new AbortController()
    void (async () => {
      for (let offset = contacts.length; offset < totalContacts && !ctl.signal.aborted; offset += 30) {
        const res = await fetch(`/api/admin/more?kind=contacts&limit=30&offset=${offset}`, { signal: ctl.signal }).catch(() => null)
        const data = await res?.json().catch(() => null)
        if (!res?.ok || !data?.rows?.length) break
        const hit = (data.rows as ContactMessage[]).find((c) => c.id === contactId)
        if (hit) {
          if (!ctl.signal.aborted) setOlder(hit)
          break
        }
      }
      if (!ctl.signal.aborted) setSearching(false)
    })()
    return () => ctl.abort()
  }, [contactId, contacts.length, totalContacts, found])

  const back = (
    <a href={`/${slug}/contacts`} className="inline-flex items-center gap-1.5 text-sm font-medium text-gold underline-offset-4 hover:underline">
      <ArrowRight className="size-4" />
      برگشت به پیام‌ها
    </a>
  )

  if (!found) {
    return (
      <div className="space-y-4">
        {back}
        <Card className="p-4">
          <EmptyState title={searching ? "در حال پیدا کردن تیکت…" : "این تیکت پیدا نشد"} hint={searching ? undefined : "شاید پاک شده باشه؛ از لیست پیام‌ها دوباره بازش کن."} />
        </Card>
      </div>
    )
  }

  const c = found
  const name = contactName(c)
  const usernameSofreh = (c.sofrehs ?? []).find((s) => s.username && s.username === c.username) ?? (c.sofrehs ?? []).find((s) => s.username)

  // Keep the list, open ticket and header in sync after a successful write.
  function commit(change: Partial<ContactMessage>) {
    const delta = change.read === undefined ? 0 : Number(c.read) - change.read
    if (delta) setUnread(Math.max(0, counts.unread + delta))
    setOlder({ ...c, ...change })
    updateInbox(data => ({
      ...data,
      unread: Math.max(0, data.unread + delta),
      contacts: data.contacts.map(row => {
        if (row.id === c.id) return { ...row, ...change }
        if (change.blocked !== undefined && c.sender_id && c.sender_id === row.sender_id) return { ...row, blocked: change.blocked }
        return row
      }),
    }))
  }

  async function saveReply() {
    const reply = draft.trim()
    if (!reply) return
    setBusyReply(true)
    setError("")
    const res = await fetch("/api/admin/contact-reply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: c.id, reply }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyReply(false)
    if (!res?.ok) return setError(data?.error ?? "جواب ثبت نشد. دوباره امتحان کن.")
    setDraft("")
    const now = Date.now()
    const thread = c.thread?.length ? c.thread : [{ id: c.id, sender: "user" as const, message: c.message, created_at: c.created_at }]
    commit({
      reply: data?.reply ?? reply,
      reply_at: now,
      read: 1,
      thread: [...thread, { id: c.id + ":" + now, sender: "admin", message: reply, created_at: now }],
    })
  }

  async function markRead(read: boolean) {
    setBusyRead(true)
    setError("")
    const res = await fetch("/api/admin/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: c.id, read }) }).catch(() => null)
    setBusyRead(false)
    if (res?.ok) commit({ read: read ? 1 : 0 })
    else setError("وضعیت پیام تغییر نکرد. دوباره تلاش کنید.")
  }

  async function moderate(action: "close" | "reopen" | "block" | "unblock") {
    const asks: Record<typeof action, string> = {
      close: "این مکالمه بسته بشه؟ کاربر دیگه نمی‌تونه توش پیام بفرسته.",
      reopen: "این مکالمه دوباره باز بشه؟",
      block: "دسترسی باز کردن تیکت برای این طرف بسته بشه؟",
      unblock: "دسترسی باز کردن تیکت برای این طرف باز بشه؟",
    }
    if (!window.confirm(asks[action])) return
    setBusyModerate(action)
    setError("")
    const res = await fetch("/api/admin/contact-moderate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: c.id, action }),
    }).catch(() => null)
    setBusyModerate("")
    if (!res?.ok) return setError("انجام نشد. دوباره امتحان کن.")
    if (action === "close") commit({ closed: true, read: 1 })
    else if (action === "reopen") commit({ closed: false })
    else commit({ blocked: action === "block" })
  }

  return (
    <div className="space-y-4">
      {back}
      <Card className={cn("overflow-hidden rounded-xl border bg-card p-0 shadow-sm", !c.read && "border-gold/70 ring-1 ring-gold/25")}>
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
          <span className="grid size-10 shrink-0 place-items-center rounded-full border border-gold/25 bg-gold/10 text-base font-extrabold text-gold">
            {[...name.trim()][0] ?? "؟"}
          </span>
          <div className="min-w-24 flex-1">
            <p dir={c.telegram ? "ltr" : "auto"} className="truncate text-base font-extrabold">
              {name}
              {c.username && <span dir="ltr" className="ms-2 text-xs font-medium text-gold">@{c.username}</span>}
            </p>
            <p className="text-xs text-muted-foreground" title={when(c.created_at)}>
              {relativeTime(c.created_at)} · {when(c.created_at)}
            </p>
          </div>
          {!c.read && <Badge variant="gold">نخونده</Badge>}
          {c.closed && <Badge variant="outline">بسته</Badge>}
          {c.blocked && <Badge variant="destructive">دسترسی بسته</Badge>}
          {c.reply && !c.closed && <Badge variant="success">جواب داده‌شده</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/40 px-4 py-3 sm:px-5">
          {c.username && usernameSofreh && (
            <a
              href={"/s/" + usernameSofreh.id}
              target="_blank"
              rel="noreferrer"
              dir="ltr"
              title="سفره‌ی این کاربر"
              className="rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[11px] font-medium text-gold transition-colors hover:bg-gold/20"
            >
              @{c.username}
            </a>
          )}
          {(c.sofrehs ?? []).filter((s) => s.id !== usernameSofreh?.id).map((s) => (
            <a
              key={s.id}
              href={"/s/" + s.id}
              target="_blank"
              rel="noreferrer"
              title="سفره‌ای که این فرستنده ساخته"
              className="rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[11px] font-medium text-gold transition-colors hover:bg-gold/20"
            >
              سفره: {s.name}
            </a>
          ))}
          {!c.can_reply && <Badge variant="outline">بدون جواب داخل اپ</Badge>}
          {c.telegram && (
            <a href={"https://t.me/" + c.telegram} target="_blank" rel="noreferrer" dir="ltr" className="text-xs font-medium text-gold underline-offset-4 hover:underline">
              t.me/{c.telegram}
            </a>
          )}
          <span className="ms-auto">
            <Button variant="ghost" size="sm" loading={busyRead} onClick={() => markRead(!c.read)}>
              {c.read ? <Mail /> : <MailOpen />}
              {c.read ? "نخونده" : "خونده شد"}
            </Button>
          </span>
        </div>
        <div className="space-y-2 px-4 py-4 sm:px-5">
          {(c.thread?.length ? c.thread : [{ id: c.id, sender: "user" as const, message: c.message, created_at: c.created_at }]).map((m) => (
            <div key={m.id} className={cn("flex", m.sender === "admin" ? "justify-start" : "justify-end")}>
              <div className={cn("max-w-[85%] rounded-2xl px-3.5 py-2.5", m.sender === "admin" ? "rounded-br-md border border-gold/40 bg-gold/10" : "rounded-bl-md bg-muted")}>
                {m.sender === "admin" && <p className="mb-1 text-xs font-bold text-gold">جواب تو</p>}
                <p className="text-[15px] leading-7 whitespace-pre-wrap wrap-anywhere">{m.message}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">{when(m.created_at)}</p>
              </div>
            </div>
          ))}
        </div>
        {c.closed ? (
          <p className="border-t border-border bg-muted/20 px-4 py-4 text-sm text-muted-foreground sm:px-5">این مکالمه بسته‌ست؛ کاربر نمی‌تونه توش پیام بفرسته.</p>
        ) : c.can_reply ? (
          <div className="border-t border-border bg-muted/20 px-4 py-4 sm:px-5">
            <label htmlFor={"contact-reply-" + c.id} className="text-sm font-medium">
              جواب توی همین تیکت
            </label>
            <Textarea id={"contact-reply-" + c.id} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000} rows={4} className="mt-2 text-base" placeholder="جوابت رو اینجا بنویس" />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button size="sm" loading={busyReply} disabled={!draft.trim()} onClick={saveReply}>
                فرستادن جواب
              </Button>
              <span className="ms-auto text-xs text-muted-foreground tabular-nums">
                {fa([...draft].length)} از {fa(2000)} حرف
              </span>
            </div>
            {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
          </div>
        ) : (
          <p className="border-t border-border bg-muted/20 px-4 py-4 text-sm text-muted-foreground sm:px-5">این پیام قبل از راه‌اندازی جواب داخل اپ اومده و داخل اپ نمی‌شه جوابش رو داد.</p>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3 sm:px-5">
          {c.closed ? (
            <Button variant="outline" size="sm" loading={busyModerate === "reopen"} onClick={() => moderate("reopen")}>
              <LockOpen />
              باز کردن مکالمه
            </Button>
          ) : (
            <Button variant="outline" size="sm" loading={busyModerate === "close"} onClick={() => moderate("close")}>
              <Lock />
              بستن مکالمه
            </Button>
          )}
          {c.blocked ? (
            <Button variant="outline" size="sm" loading={busyModerate === "unblock"} onClick={() => moderate("unblock")}>
              <Ban />
              باز کردن دسترسی تیکت
            </Button>
          ) : (
            <Button variant="outline" size="sm" loading={busyModerate === "block"} onClick={() => moderate("block")}>
              <Ban />
              بستن دسترسی تیکت
            </Button>
          )}
          {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
        </div>
      </Card>
    </div>
  )
}

export function ContactsPage({ slug, contacts, totalContacts, unread }: { slug: string; contacts: ContactMessage[]; totalContacts: number; unread: number }) {
  const { updateInbox, setUnread } = useAdminApp()
  const [busyAll, setBusyAll] = useState(false)
  const [onlyUnread, setOnlyUnread] = useState(false)
  const [contactQuery, setContactQuery] = useState("")
  const [failed, setFailed] = useState(false)
  const [busyMoreContacts, setBusyMoreContacts] = useState(false)

  async function loadMoreContacts() {
    setBusyMoreContacts(true)
    const res = await fetch(`/api/admin/more?kind=contacts&limit=30&offset=${contacts.length}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyMoreContacts(false)
    setFailed(!res?.ok || !data)
    if (!res?.ok || !data) return
    updateInbox(prev => {
      const known = new Set(prev.contacts.map(row => row.id))
      return { ...prev, contacts: [...prev.contacts, ...data.rows.filter((row: ContactMessage) => !known.has(row.id))] }
    })
  }


  async function markAllRead() {
    setBusyAll(true)
    const res = await fetch("/api/admin/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ all: true }) }).catch(() => null)
    setBusyAll(false)
    setFailed(!res?.ok)
    if (res?.ok) {
      setUnread(0)
      updateInbox(prev => ({ ...prev, unread: 0, contacts: prev.contacts.map(c => c.read ? c : { ...c, read: 1 }) }))
    }
  }

  const cq = useDeferredValue(contactQuery).trim().toLowerCase().replace(/^@/, "")
  const shownContacts = useMemo(() => contacts.filter(c => {
    if (onlyUnread && c.read) return false
    if (!cq) return true
    return [c.contact, c.telegram, c.message, c.reply, c.sender_id, c.username].some(t => t?.toLowerCase().includes(cq))
      || c.thread?.some(m => m.message.toLowerCase().includes(cq))
      || c.sofrehs?.some(s => s.name.toLowerCase().includes(cq))
  }), [contacts, onlyUnread, cq])

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:min-w-56 sm:flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={contactQuery}
              onChange={(e) => setContactQuery(e.target.value)}
              placeholder="جست‌وجوی اسم، نام کاربری یا متن پیام"
              className="h-10 ps-9"
              aria-label="جست‌وجوی اسم، نام کاربری یا متن پیام"
            />
          </div>
          <Button
            variant={onlyUnread ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={onlyUnread}
            onClick={() => setOnlyUnread((v) => !v)}
            className={cn(onlyUnread && "bg-gold/15 font-bold text-gold hover:bg-gold/20")}
          >
            <Mail />
            فقط نخونده‌ها
            {unread > 0 && <Badge variant="gold">{fa(unread)}</Badge>}
          </Button>
          {unread > 0 && (
            <Button variant="outline" size="sm" loading={busyAll} onClick={markAllRead}>
              <CheckCheck />
              همه خوانده شد
            </Button>
          )}
          <span className="ms-auto text-xs whitespace-nowrap text-muted-foreground tabular-nums">
            {fa(shownContacts.length)} از {fa(totalContacts)} پیام
          </span>
        </div>
        {contacts.length < totalContacts && (
          <p className="mt-2.5 text-xs text-muted-foreground">
            نمایش و جست‌وجو در {fa(contacts.length)} پیام آخر از مجموع {fa(totalContacts)} پیام
          </p>
        )}
      </Card>

      {failed && <p role="alert" className="text-sm text-destructive">عملیات انجام نشد. دوباره تلاش کنید.</p>}
      {shownContacts.length === 0 ? (
        <Card className="p-4">
          <EmptyState
            title={contacts.length === 0 ? "هنوز پیامی نیومده" : "پیامی پیدا نشد"}
            hint={contacts.length === 0 ? "پیام‌های فرم ارتباط اینجا میان." : "جست‌وجو یا فیلتر رو عوض کن."}
          />
        </Card>
      ) : (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
          {shownContacts.map((c) => (
            <ContactCard key={c.id} slug={slug} contact={c} />
          ))}
        </ul>
      )}
      {contacts.length < totalContacts && (
        <Button variant="outline" size="sm" loading={busyMoreContacts} onClick={loadMoreContacts} className="w-full">
          نمایش بیشتر
        </Button>
      )}
    </div>
  )
}
