"use client"

import { memo, useDeferredValue, useEffect, useState } from "react"
import { ArrowRight, Ban, CheckCheck, ChevronLeft, Lock, LockOpen, Mail, MailOpen, Search } from "lucide-react"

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
      <Card
        className={cn(
          "overflow-hidden rounded-xl border bg-card p-0 shadow-sm",
          !c.read && "border-gold/70 ring-1 ring-gold/25",
        )}
      >
        <a
          href={`/${slug}/contacts/${encodeURIComponent(c.id)}`}
          className="flex w-full items-center gap-3 px-3.5 py-2.5 text-start transition-colors hover:bg-muted/40 sm:px-4"
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-full border border-gold/25 bg-gold/10 text-sm font-extrabold text-gold">
            {[...name.trim()][0] ?? "؟"}
          </span>
          <span dir={c.telegram ? "ltr" : "auto"} className={cn("min-w-0 flex-1 truncate text-sm", !c.read ? "font-extrabold" : "font-medium")}>
            {name}
            {c.username && <span dir="ltr" className="ms-2 text-xs font-medium text-gold">@{c.username}</span>}
          </span>
          {!c.read && <Badge variant="gold">نخونده</Badge>}
          {c.closed && <Badge variant="outline">بسته</Badge>}
          {c.blocked && <Badge variant="destructive">دسترسی بسته</Badge>}
          {c.reply && !c.closed && <Badge variant="success">جواب داده‌شده</Badge>}
          <span className="hidden shrink-0 text-xs text-muted-foreground sm:block" title={when(c.created_at)}>
            {relativeTime(c.created_at)}
          </span>
          <ChevronLeft className="size-4 shrink-0 text-muted-foreground" />
        </a>
      </Card>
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
  const [found, setFound] = useState<ContactMessage | null>(() => contacts.find((c) => c.id === contactId) ?? null)
  const [searching, setSearching] = useState(!found)
  const [draft, setDraft] = useState("")
  const [busyReply, setBusyReply] = useState(false)
  const [busyRead, setBusyRead] = useState(false)
  const [busyModerate, setBusyModerate] = useState("")
  const [error, setError] = useState("")

  // The list props hold only the newest page; an older ticket (opened
  // after «نمایش بیشتر», or by direct link) is paged in until found.
  useEffect(() => {
    if (found || !contactId) return
    let cancelled = false
    ;(async () => {
      for (let offset = contacts.length; offset < totalContacts && !cancelled; offset += 30) {
        const res = await fetch(`/api/admin/more?kind=contacts&limit=30&offset=${offset}`).catch(() => null)
        const data = await res?.json().catch(() => null)
        if (!res?.ok || !data?.rows?.length) break
        const hit = (data.rows as ContactMessage[]).find((c) => c.id === contactId)
        if (hit) {
          if (!cancelled) setFound(hit)
          break
        }
      }
      if (!cancelled) setSearching(false)
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactId])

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
    setFound((prev) =>
      prev
        ? {
            ...prev,
            reply: data?.reply ?? reply,
            reply_at: Date.now(),
            read: 1,
            thread: [...(prev.thread ?? [{ id: prev.id, sender: "user" as const, message: prev.message, created_at: prev.created_at }]), { id: prev.id + ":" + Date.now(), sender: "admin" as const, message: reply, created_at: Date.now() }],
          }
        : prev,
    )
  }

  async function markRead(read: boolean) {
    setBusyRead(true)
    const res = await fetch("/api/admin/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: c.id, read }) }).catch(() => null)
    setBusyRead(false)
    if (res?.ok) setFound((prev) => (prev ? { ...prev, read: read ? 1 : 0 } : prev))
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
    setFound((prev) =>
      prev
        ? {
            ...prev,
            closed: action === "close" ? true : action === "reopen" ? false : prev.closed,
            blocked: action === "block" ? true : action === "unblock" ? false : prev.blocked,
            read: action === "close" ? 1 : prev.read,
          }
        : prev,
    )
  }

  return (
    <div className="space-y-4">
      {back}
      <Card className={cn("overflow-hidden rounded-xl border bg-card p-0 shadow-sm", !c.read && "border-gold/70 ring-1 ring-gold/25")}>
        <div className="flex items-center gap-3 px-4 py-3 sm:px-5">
          <span className="grid size-10 shrink-0 place-items-center rounded-full border border-gold/25 bg-gold/10 text-base font-extrabold text-gold">
            {[...name.trim()][0] ?? "؟"}
          </span>
          <div className="min-w-0 flex-1">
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
                <p className="text-[15px] leading-7 whitespace-pre-wrap">{m.message}</p>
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
          {error && c.closed && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </Card>
    </div>
  )
}

export function ContactsPage({ slug, contacts, totalContacts, unread }: { slug: string; contacts: ContactMessage[]; totalContacts: number; unread: number }) {
  const [readOverrides, setReadOverrides] = useState<Record<string, boolean>>({})
  const [replyOverrides] = useState<Record<string, { reply: string | null; reply_at: number | null }>>({})
  const [threadAppends] = useState<Record<string, ContactMessage["thread"]>>({})
  const [modOverrides] = useState<Record<string, { closed?: boolean; blocked?: boolean }>>({})
  const [busyAll, setBusyAll] = useState(false)
  const [onlyUnread, setOnlyUnread] = useState(false)
  const [contactQuery, setContactQuery] = useState("")
  const [moreContacts, setMoreContacts] = useState<ContactMessage[]>([])
  const [busyMoreContacts, setBusyMoreContacts] = useState(false)

  async function loadMoreContacts() {
    setBusyMoreContacts(true)
    const res = await fetch(`/api/admin/more?kind=contacts&limit=30&offset=${contacts.length + moreContacts.length}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyMoreContacts(false)
    if (!res?.ok || !data) return
    setMoreContacts([...moreContacts, ...data.rows])
  }


  async function markAllRead() {
    setBusyAll(true)
    const res = await fetch("/api/admin/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ all: true }) }).catch(() => null)
    setBusyAll(false)
    if (res?.ok) {
      setReadOverrides((o) => {
        const next = { ...o }
        for (const c of [...contacts, ...moreContacts]) next[c.id] = true
        return next
      })
    }
  }



  const allContacts = [...contacts, ...moreContacts].map((c) => {
    const ro = replyOverrides[c.id]
    const read = readOverrides[c.id]
    const appends = threadAppends[c.id]
    const mod = modOverrides[c.id]
    const blocked = mod?.blocked ?? c.blocked
    if (!ro && read === undefined && !appends && !mod) return c
    // Blocking is per sender: every ticket from that sender shows it.
    const senderBlocked = blocked || (c.sender_id != null && [...contacts, ...moreContacts].some((o) => o.sender_id === c.sender_id && (modOverrides[o.id]?.blocked ?? o.blocked)))
    // Drop optimistic appends the server thread already contains (same
    // admin text around the same time), so a refetch never doubles them.
    const freshAppends = appends?.filter(
      (a) => !(c.thread ?? []).some((m) => m.sender === "admin" && m.message === a.message && Math.abs(m.created_at - a.created_at) < 10 * 60 * 1000),
    )
    return { ...c, ...(ro ?? {}), read: read === undefined ? c.read : read ? 1 : 0, thread: freshAppends?.length ? [...(c.thread ?? []), ...freshAppends] : c.thread, closed: mod?.closed ?? c.closed, blocked: senderBlocked }
  })
  const unreadNow = Math.max(0, unread - Object.entries(readOverrides).filter(([id, r]) => r && contacts.concat(moreContacts).find((c) => c.id === id && !c.read)).length)
  const cq = useDeferredValue(contactQuery).trim()
  const shownContacts = allContacts.filter(
    (c) => (!onlyUnread || !c.read) && (cq === "" || c.contact.includes(cq) || (c.telegram ?? "").includes(cq.replace(/^@/, "")) || c.message.includes(cq) || (c.reply ?? "").includes(cq) || (c.thread ?? []).some((m) => m.message.includes(cq)) || (c.sender_id ?? "").includes(cq) || (c.username ?? "").includes(cq.replace(/^@/, "")) || (c.sofrehs ?? []).some((s) => s.name.includes(cq))),
  )

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-0 flex-1 sm:min-w-56">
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
            {unreadNow > 0 && <Badge variant="gold">{fa(unreadNow)}</Badge>}
          </Button>
          {unreadNow > 0 && (
            <Button variant="outline" size="sm" loading={busyAll} onClick={markAllRead}>
              <CheckCheck />
              همه خوانده شد
            </Button>
          )}
          <span className="ms-auto text-xs whitespace-nowrap text-muted-foreground tabular-nums">
            {fa(shownContacts.length)} از {fa(totalContacts)} پیام
          </span>
        </div>
        {allContacts.length < totalContacts && (
          <p className="mt-2.5 text-xs text-muted-foreground">
            نمایش {fa(allContacts.length)} پیام آخر از مجموع {fa(totalContacts)} پیام
          </p>
        )}
      </Card>

      {shownContacts.length === 0 ? (
        <Card className="p-4">
          <EmptyState
            title={allContacts.length === 0 ? "هنوز پیامی نیومده" : "پیامی پیدا نشد"}
            hint={allContacts.length === 0 ? "پیام‌های فرم ارتباط اینجا میان." : "جست‌وجو یا فیلتر رو عوض کن."}
          />
        </Card>
      ) : (
        <ul className="space-y-2">
          {shownContacts.map((c) => (
            <ContactCard key={c.id + ":" + (c.reply_at ?? 0)} slug={slug} contact={c} />
          ))}
        </ul>
      )}
      {cq === "" && allContacts.length < totalContacts && (
        <Button variant="outline" size="sm" loading={busyMoreContacts} onClick={loadMoreContacts} className="w-full">
          نمایش بیشتر
        </Button>
      )}
    </div>
  )
}
