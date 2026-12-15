"use client"

import { memo, useCallback, useDeferredValue, useState } from "react"
import { CheckCheck, Mail, MailOpen, Search } from "lucide-react"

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

const ContactCard = memo(function ContactCard({
  contact: c,
  busyRead,
  senderCount,
  onMarkRead,
  onReplySaved,
  onSenderFilter,
}: {
  contact: ContactMessage
  busyRead: boolean
  senderCount: number
  onMarkRead: (id: string, read: boolean) => void
  onReplySaved: (id: string, reply: string | null) => void
  onSenderFilter: (senderId: string) => void
}) {
  const [draft, setDraft] = useState(c.reply ?? "")
  const [busyReply, setBusyReply] = useState(false)
  const [error, setError] = useState("")
  const unchanged = draft.trim() === (c.reply ?? "")
  const name = c.telegram ? "@" + c.telegram : c.contact || "بی‌نام"
  const usernameSofreh = (c.sofrehs ?? []).find((s) => s.username && s.username === c.username) ?? (c.sofrehs ?? []).find((s) => s.username)

  async function saveReply(reply: string) {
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
    onReplySaved(c.id, data?.reply ?? null)
  }

  return (
    <li className="[content-visibility:auto] [contain-intrinsic-size:auto_240px]">
      <Card className={cn("p-4 sm:p-5", !c.read && "border-gold/40", c.read && "opacity-80")}>
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full border border-gold/25 bg-gold/10 font-extrabold text-gold">
            {[...name.trim()][0] ?? "؟"}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p dir={c.telegram ? "ltr" : "auto"} className="min-w-0 truncate text-sm font-bold">{name}</p>
              {c.username && usernameSofreh ? (
                <a
                  href={"/s/" + usernameSofreh.id}
                  target="_blank"
                  rel="noreferrer"
                  dir="ltr"
                  title="سفره‌ی این کاربر"
                  className="rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[11px] font-medium text-gold transition-colors hover:bg-gold/20"
                >
                  @{c.username}
                  {senderCount > 1 && <span dir="rtl"> · {fa(senderCount)} پیام</span>}
                </a>
              ) : c.sender_id ? (
                <button
                  type="button"
                  dir="ltr"
                  onClick={() => onSenderFilter(c.sender_id!)}
                  title="فقط پیام‌های همین فرستنده"
                  className="rounded-full border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-gold/50 hover:text-gold"
                >
                  {c.sender_id}
                  {senderCount > 1 && <span dir="rtl" className="font-sans"> · {fa(senderCount)} پیام</span>}
                </button>
              ) : null}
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
              {!c.read && <Badge variant="gold">نخونده</Badge>}
              {c.reply && <Badge variant="success">جواب داده‌شده</Badge>}
              {!c.can_reply && <Badge variant="outline">بدون جواب داخل اپ</Badge>}
              {c.telegram && (
                <a
                  href={"https://t.me/" + c.telegram}
                  target="_blank"
                  rel="noreferrer"
                  dir="ltr"
                  className="text-xs font-medium text-gold underline-offset-4 hover:underline"
                >
                  t.me/{c.telegram}
                </a>
              )}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground" title={when(c.created_at)}>
              {relativeTime(c.created_at)} · {when(c.created_at)}
            </p>
          </div>
          <Button variant="ghost" size="sm" loading={busyRead} onClick={() => onMarkRead(c.id, !c.read)}>
            {c.read ? <Mail /> : <MailOpen />}
            {c.read ? "نخونده" : "خونده شد"}
          </Button>
        </div>
        <p className="mt-3 text-[15px] leading-7 whitespace-pre-wrap">{c.message}</p>

        {c.can_reply ? (
          <div className="mt-4 border-t border-border/60 pt-4">
            {c.reply && (
              <div className="mb-3 rounded-xl border border-gold/40 bg-gold/5 p-3.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-bold text-gold">جواب تو</p>
                  {c.reply_at && <p className="text-xs text-muted-foreground">{when(c.reply_at)}</p>}
                </div>
                <p className="mt-2 text-[15px] leading-7 whitespace-pre-wrap">{c.reply}</p>
              </div>
            )}
            <label htmlFor={"contact-reply-" + c.id} className="text-sm font-medium">
              {c.reply ? "ویرایش جواب" : "جواب داخل اپ"}
            </label>
            <Textarea
              id={"contact-reply-" + c.id}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={2000}
              rows={4}
              className="mt-2 text-base"
              placeholder="جوابت رو اینجا بنویس"
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button size="sm" loading={busyReply} disabled={unchanged || !draft.trim()} onClick={() => saveReply(draft)}>
                {c.reply ? "ثبت تغییر" : "فرستادن جواب"}
              </Button>
              {c.reply && (
                <Button variant="ghost" size="sm" disabled={busyReply} onClick={() => saveReply("")}>
                  پاک کردن جواب
                </Button>
              )}
              <span className="ms-auto text-xs text-muted-foreground tabular-nums">
                {fa([...draft].length)} از {fa(2000)} حرف
              </span>
            </div>
            {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
          </div>
        ) : (
          <p className="mt-4 border-t border-border/60 pt-3 text-sm text-muted-foreground">
            این پیام قبل از راه‌اندازی جواب داخل اپ اومده و داخل اپ نمی‌شه جوابش رو داد.
          </p>
        )}
      </Card>
    </li>
  )
})

export function ContactsPage({ contacts, totalContacts, unread }: { contacts: ContactMessage[]; totalContacts: number; unread: number }) {
  const [readOverrides, setReadOverrides] = useState<Record<string, boolean>>({})
  const [replyOverrides, setReplyOverrides] = useState<Record<string, { reply: string | null; reply_at: number | null }>>({})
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

  // Optimistic read/reply state: no router.refresh() full-page re-render
  // on the busy server for one card action.
  const markRead = useCallback(async (id: string, read: boolean) => {
    setReadOverrides((o) => ({ ...o, [id]: read }))
    const res = await fetch("/api/admin/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, read }) }).catch(() => null)
    if (!res?.ok) setReadOverrides((o) => ({ ...o, [id]: !read }))
  }, [])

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

  const replySaved = useCallback((id: string, reply: string | null) => {
    setReplyOverrides((o) => ({ ...o, [id]: { reply, reply_at: reply ? Date.now() : null } }))
    setReadOverrides((o) => ({ ...o, [id]: true }))
  }, [])

  const allContacts = [...contacts, ...moreContacts].map((c) => {
    const ro = replyOverrides[c.id]
    const read = readOverrides[c.id]
    if (!ro && read === undefined) return c
    return { ...c, ...(ro ?? {}), read: read === undefined ? c.read : read ? 1 : 0 }
  })
  const unreadNow = Math.max(0, unread - Object.entries(readOverrides).filter(([id, r]) => r && contacts.concat(moreContacts).find((c) => c.id === id && !c.read)).length)
  const senderCounts = new Map<string, number>()
  for (const c of allContacts) if (c.sender_id) senderCounts.set(c.sender_id, (senderCounts.get(c.sender_id) ?? 0) + 1)
  const cq = useDeferredValue(contactQuery).trim()
  const shownContacts = allContacts.filter(
    (c) => (!onlyUnread || !c.read) && (cq === "" || c.contact.includes(cq) || (c.telegram ?? "").includes(cq.replace(/^@/, "")) || c.message.includes(cq) || (c.reply ?? "").includes(cq) || (c.sender_id ?? "").includes(cq) || (c.username ?? "").includes(cq.replace(/^@/, "")) || (c.sofrehs ?? []).some((s) => s.name.includes(cq))),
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
        <ul className="space-y-3">
          {shownContacts.map((c) => (
            <ContactCard key={c.id + ":" + (c.reply_at ?? 0)} contact={c} busyRead={false} senderCount={c.sender_id ? (senderCounts.get(c.sender_id) ?? 1) : 0} onMarkRead={markRead} onReplySaved={replySaved} onSenderFilter={setContactQuery} />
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
