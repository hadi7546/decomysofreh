"use client"

import { memo, useEffect, useRef, useState } from "react"
import { ArrowRight, Ban, CheckCheck, ChevronLeft, Lock, LockOpen, Mail, MailOpen, Search, ShoppingBag } from "lucide-react"

import { useAdminApp } from "./app"
import { fa } from "@/lib/format"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import type { ContactMessage as BaseContact } from "@/lib/types"
import { cn } from "@/lib/utils"
import { relativeTime, when } from "@/components/admin/common"
import { EmptyState } from "@/components/admin/primitives"
import { PurchaseClaimsCard } from "./purchase-claims"

import { TicketWorkflow, QuickReplies, statuses, selectClass, type Workflow } from "./ticket-workflow"

type ContactMessage = BaseContact & { ticketStatus?: Workflow["status"]; assignee?: string; workflow?: Workflow }

function contactName(c: ContactMessage) {
  return c.telegram ? "@" + c.telegram : c.contact || "بی‌نام"
}

// One small box per ticket in the list; clicking it goes to the
// ticket's own admin page (/<slug>/contacts/<id>), never expands here.
const ContactCard = memo(function ContactCard({ slug, contact: c }: { slug: string; contact: ContactMessage }) {
  const name = contactName(c)
  return (
    <li>
      <a href={`/${slug}/${c.order_related ? "orders" : "contacts"}/${encodeURIComponent(c.id)}`}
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
          <span className="mt-1 block truncate text-xs text-muted-foreground">{c.preview || c.reply || c.message}</span>
        </span>
        <span className="flex flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
          {c.order_related && <Badge variant="gold"><ShoppingBag />سفارش</Badge>}
          {c.closed && <Badge variant="outline">بسته</Badge>}
          {c.blocked && <Badge variant="destructive">مسدود</Badge>}
          {!c.closed && c.ticketStatus && <Badge variant={c.ticketStatus === "waiting" ? "success" : "outline"}>{statuses[c.ticketStatus]}</Badge>}
          {c.assignee && <span dir="ltr" className="max-w-24 truncate text-xs text-gold">@{c.assignee}</span>}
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
  contactId,
}: { slug: string; contactId: string | null }) {
  const { updateInbox, setUnread, counts, drafts, route } = useAdminApp()
  const orders = route === "order"
  const [found, setOlder] = useState<ContactMessage | null>(null)
  const [searching, setSearching] = useState(true)
  const [revision, reload] = useState(0)
  const [lookupFailed, setLookupFailed] = useState(false)
  const [draft, setText] = useState(() => drafts.get(contactId ?? "") ?? "")
  function setDraft(text: string) {
    setText(text)
    if (!contactId) return
    if (text) drafts.set(contactId, text)
    else drafts.delete(contactId)
  }
  const [busyReply, setBusyReply] = useState(false)
  const [busyRead, setBusyRead] = useState(false)
  const [busyModerate, setBusyModerate] = useState("")
  const [error, setError] = useState("")

  useEffect(() => {
    if (!contactId) return
    setLookupFailed(false)
    const ctl = new AbortController()
    fetch("/api/admin/inbox?id=" + encodeURIComponent(contactId), { signal: ctl.signal })
      .then(async res => {
        if (res.status === 404) return null
        if (!res.ok) throw new Error()
        return res.json()
      })
      .then(ticket => { if (!ctl.signal.aborted) { setOlder(ticket) } })
      .catch(() => { if (!ctl.signal.aborted) setLookupFailed(true) })
      .finally(() => { if (!ctl.signal.aborted) setSearching(false) })
    return () => ctl.abort()
  }, [contactId, revision])

  const back = (
    <a href={`/${slug}/${orders ? "orders" : "contacts"}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-gold underline-offset-4 hover:underline">
      <ArrowRight className="size-4" />
      {orders ? "برگشت به سفارش‌ها" : "برگشت به پیام‌ها"}
    </a>
  )

  if (!found) {
    return (
      <div className="space-y-4">
        {back}
        <Card className="p-4">
          {lookupFailed ? <Button onClick={() => location.reload()}>تلاش دوباره</Button> : <EmptyState title={searching ? "در حال پیدا کردن تیکت…" : "این تیکت پیدا نشد"} hint={searching ? undefined : orders ? "شاید پاک شده باشه؛ از لیست سفارش‌ها دوباره بازش کن." : "شاید پاک شده باشه؛ از لیست پیام‌ها دوباره بازش کن."} />}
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
    if (delta) setUnread(Math.max(0, (orders ? counts.unreadOrders ?? 0 : counts.unread) + delta), orders)
    setOlder(current => current ? { ...current, ...change } : current)
    if (change.reply !== undefined || change.closed !== undefined) reload(n => n + 1)
    updateInbox(data => ({
      ...data,
      unread: Math.max(0, data.unread + delta),
      contacts: data.contacts.map(row => {
        if (row.id === c.id) return { ...row, ...change, ticketStatus: change.closed ? "resolved" : change.reply ? "waiting" : change.closed === false ? (c.reply ? "waiting" : "new") : (row as ContactMessage).ticketStatus, preview: change.reply ?? row.preview, thread: [] }
        if (change.blocked !== undefined && c.sender_id && c.sender_id === row.sender_id) return { ...row, blocked: change.blocked }
        return row
      }),
    }), orders)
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
    if (drafts.get(c.id) === draft) setDraft("")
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
          {c.order_related && <Badge variant="gold"><ShoppingBag />سفارش محصول</Badge>}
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
        {c.workflow && <TicketWorkflow key={c.workflow.version + ":" + revision} workflow={c.workflow} closed={c.closed} id={c.id}
          onConflict={() => { setError("این تیکت تغییر کرده. اطلاعات تازه را بررسی کن."); reload(n => n + 1) }}
          onSave={workflow => {
            setOlder(current => current ? { ...current, workflow } : current)
            commit({ ticketStatus: workflow.status, assignee: workflow.assignee })
          }}
        />}
        {lookupFailed && <Button variant="outline" onClick={() => reload(n => n + 1)}>تلاش دوباره برای دریافت وضعیت</Button>}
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
            {!busyReply && <QuickReplies draft={draft} insert={setDraft} />}
            <Textarea disabled={busyReply} id={"contact-reply-" + c.id} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000} rows={4} className="mt-2 text-base" placeholder="جوابت رو اینجا بنویس" />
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

type InboxProps = { slug: string; contacts: ContactMessage[]; totalContacts: number; unread: number; inboxMore?: boolean }

export function ContactsPage(props: InboxProps) { return <InboxPage {...props} orders={false} /> }
// Orders = purchase-claim decisions on top, then the product-order
// tickets with their messages, so approving a claim and answering
// its buyer happen in the same section.
export function OrdersPage(props: InboxProps) {
  const { role } = useAdminApp()
  return (
    <div className="space-y-4">
      {role !== "support" && <PurchaseClaimsCard />}
      <InboxPage {...props} orders />
    </div>
  )
}

// General messages and product orders are separate admin sections;
// this list renders one or the other, never both.
function InboxPage({ slug, contacts, totalContacts, unread, inboxMore, orders }: InboxProps & { orders: boolean }) {
  const { updateInbox, setUnread, filter, username } = useAdminApp()
  const [status, setStatus] = useState("")
  const [assignment, setAssignment] = useState("")
  const [markFailed, setMarkFailed] = useState(false)
  const [busyAll, setBusyAll] = useState(false)
  const [onlyUnread, setOnlyUnread] = useState(false)
  const [contactQuery, setContactQuery] = useState("")
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!filter) return
    setStatus([...Object.keys(statuses), "open", "unanswered"].includes(filter) ? filter : "")
    setAssignment("")
    setOnlyUnread(filter === "unread")
    setContactQuery(filter.startsWith("find:") ? filter.slice(5) : "")
  }, [filter])
  const query = contactQuery.trim()
  const filtered = Boolean(query || onlyUnread || status || assignment)
  const [results, setResults] = useState<ContactMessage[]>([])
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const pending = useRef<AbortController | null>(null)

  async function loadPage(offset: number) {
    pending.current?.abort()
    const ctl = new AbortController()
    pending.current = ctl
    setLoading(true)
    setFailed(false)
    try {
      const params = new URLSearchParams({ status, assignment, q: query, unread: onlyUnread ? "1" : "0", order: orders ? "1" : "0", offset: String(offset) })
      const res = await fetch("/api/admin/inbox?" + params, { signal: ctl.signal })
      if (!res.ok) throw new Error()
      const data: { rows: ContactMessage[]; more: boolean } = await res.json()
      if (ctl.signal.aborted) return
      function merge(old: ContactMessage[]) {
        const rows = new Map(old.map(c => [c.id, c]))
        for (const row of data.rows) rows.set(row.id, row)
        return Array.from(rows.values())
      }
      if (filtered) {
        setResults(old => offset ? merge(old) : data.rows)
        setMore(data.more)
      } else {
        updateInbox(prev => ({ ...prev, contacts: merge(prev.contacts), inboxMore: data.more }), orders)
      }
    } catch {
      if (!ctl.signal.aborted) setFailed(true)
    } finally {
      if (!ctl.signal.aborted) setLoading(false)
    }
  }

  useEffect(() => {
    setFailed(false)
    setResults([])
    setMore(false)
    setLoading(filtered)
    const timer = filtered ? setTimeout(() => void loadPage(0), 350) : undefined
    return () => {
      clearTimeout(timer)
      pending.current?.abort()
    }
  }, [query, onlyUnread, unread, orders, status, assignment])

  const shownContacts = filtered ? results : contacts
  const hasMore = filtered ? more : inboxMore ?? (contacts.length < totalContacts)

  async function markAllRead() {
    setBusyAll(true)
    const res = await fetch("/api/admin/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ all: true, orders }) }).catch(() => null)
    setBusyAll(false)
    setMarkFailed(!res?.ok)
    if (res?.ok) {
      setUnread(0, orders)
      updateInbox(prev => ({ ...prev, unread: 0, contacts: prev.contacts.map(c => c.read ? c : { ...c, read: 1 }) }), orders)
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:min-w-56 sm:flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search" maxLength={128} value={contactQuery}
              onChange={(e) => setContactQuery(e.target.value)}
              placeholder={orders ? "جست‌وجو در سفارش‌ها، کاربران و سفره‌ها" : "جست‌وجو در همهٔ پیام‌ها، کاربران و سفره‌ها"}
              className="h-10 ps-9"
              aria-label={orders ? "جست‌وجو در سفارش‌ها، کاربران و سفره‌ها" : "جست‌وجو در همهٔ پیام‌ها، کاربران و سفره‌ها"}
            />
          </div>
          <select aria-label="فیلتر وضعیت" className={selectClass} value={status} onChange={e => setStatus(e.target.value)}>
            <option value="">همهٔ وضعیت‌ها</option>
            <option value="open">همهٔ بازها</option>
            <option value="unanswered">بی‌پاسخ</option>
            {Object.entries(statuses).map(([v,label]) => <option key={v} value={v}>{label}</option>)}
          </select>
          <select aria-label="فیلتر مسئول" className={selectClass} value={assignment} onChange={e => setAssignment(e.target.value)}>
            <option value="">همهٔ مسئولان</option>
            {username && <option value="mine">سپرده‌شده به من</option>}
            <option value="unassigned">بدون مسئول</option>
          </select>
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
            {fa(shownContacts.length)} از {fa(totalContacts)} {orders ? "سفارش" : "پیام"}
          </span>
        </div>
        {loading && <p role="status" className="mt-2 text-sm">{orders ? "در حال دریافت سفارش‌ها…" : "در حال دریافت پیام‌ها…"}</p>}
      </Card>

      {markFailed && <p role="alert" className="text-sm text-destructive">{orders ? "وضعیت خواندن سفارش‌ها تغییر نکرد." : "وضعیت خواندن پیام‌ها تغییر نکرد."}</p>}
      {failed && <p role="alert" className="text-sm text-destructive">عملیات انجام نشد. دوباره تلاش کنید. <button className="text-gold" onClick={() => void loadPage(shownContacts.length)}>تلاش دوباره</button></p>}
      {shownContacts.length === 0 && (loading || failed) ? null : shownContacts.length === 0 ? (
        <Card className="p-4">
          <EmptyState
            title={contacts.length === 0 ? (orders ? "هنوز سفارشی نیومده" : "هنوز پیامی نیومده") : (orders ? "سفارشی پیدا نشد" : "پیامی پیدا نشد")}
            hint={contacts.length === 0 ? (orders ? "تیکت‌های خرید محصول همراه با پیام‌هاشون اینجا میان." : "پیام‌های فرم ارتباط اینجا میان؛ خرید محصول توی بخش سفارش‌هاست.") : "جست‌وجو یا فیلتر رو عوض کن."}
          />
        </Card>
      ) : (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
          {shownContacts.map((c) => (
            <ContactCard key={c.id} slug={slug} contact={c} />
          ))}
        </ul>
      )}
      {hasMore && (
        <Button variant="outline" size="sm" loading={loading} onClick={() => void loadPage(shownContacts.length)} className="w-full">
          نمایش بیشتر
        </Button>
      )}
    </div>
  )
}
