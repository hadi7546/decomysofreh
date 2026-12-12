"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { fa } from "@/components/sofreh"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import type { ContactMessage } from "@/lib/db"
import { cn } from "@/lib/utils"
import { when } from "@/components/admin/common"

function ContactCard({
  contact: c,
  busyRead,
  onMarkRead,
  onReplySaved,
}: {
  contact: ContactMessage
  busyRead: boolean
  onMarkRead: (id: string, read: boolean) => void
  onReplySaved: (id: string, reply: string | null) => void
}) {
  const [draft, setDraft] = useState(c.reply ?? "")
  const [busyReply, setBusyReply] = useState(false)
  const [error, setError] = useState("")
  const unchanged = draft.trim() === (c.reply ?? "")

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
    <li className={cn("rounded-2xl border bg-card p-4", c.read ? "opacity-70" : "border-gold/40")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 text-sm text-muted-foreground">
          <span className="text-foreground">{c.contact || "بی‌نام"}</span>
          <span className="mx-2">·</span>
          {when(c.created_at)}
        </div>
        <Button variant="ghost" size="sm" loading={busyRead} onClick={() => onMarkRead(c.id, !c.read)}>
          {c.read ? "نخونده" : "خونده شد"}
        </Button>
      </div>
      <p className="mt-2 text-[15px] leading-7 whitespace-pre-wrap">{c.message}</p>

      {c.can_reply ? (
        <div className="mt-4 border-t border-border/60 pt-4">
          {c.reply && (
            <div className="mb-3 rounded-xl border border-gold/40 bg-gold/5 p-3">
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
            <span className="ms-auto text-xs text-muted-foreground">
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
    </li>
  )
}

export function ContactsPage({ contacts, totalContacts, unread }: { contacts: ContactMessage[]; totalContacts: number; unread: number }) {
  const router = useRouter()
  const [, startRefresh] = useTransition()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [busyAll, setBusyAll] = useState(false)
  const [onlyUnread, setOnlyUnread] = useState(false)
  const [contactQuery, setContactQuery] = useState("")
  const [moreContacts, setMoreContacts] = useState<ContactMessage[]>([])
  const [busyMoreContacts, setBusyMoreContacts] = useState(false)

  const refresh = () => startRefresh(() => router.refresh())

  async function loadMoreContacts() {
    setBusyMoreContacts(true)
    const res = await fetch(`/api/admin/more?kind=contacts&limit=30&offset=${contacts.length + moreContacts.length}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyMoreContacts(false)
    if (!res?.ok || !data) return
    setMoreContacts([...moreContacts, ...data.rows])
  }

  async function markRead(id: string, read: boolean) {
    setBusyId(id)
    await fetch("/api/admin/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, read }) }).catch(() => null)
    setBusyId(null)
    refresh()
  }

  async function markAllRead() {
    setBusyAll(true)
    await fetch("/api/admin/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ all: true }) }).catch(() => null)
    setBusyAll(false)
    refresh()
  }

  function replySaved(id: string, reply: string | null) {
    setMoreContacts((rows) => rows.map((row) => (row.id === id ? { ...row, reply, reply_at: reply ? Date.now() : null, read: 1 } : row)))
    refresh()
  }

  const allContacts = [...contacts, ...moreContacts]
  const cq = contactQuery.trim()
  const shownContacts = allContacts.filter(
    (c) => (!onlyUnread || !c.read) && (cq === "" || c.contact.includes(cq) || c.message.includes(cq) || (c.reply ?? "").includes(cq)),
  )

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">
          پیام‌های ارتباط
          {unread > 0 && <span className="ms-2 text-sm font-medium text-gold">{fa(unread)} نخونده</span>}
        </h1>
        <div className="flex items-center gap-1">
          <Button variant={onlyUnread ? "secondary" : "ghost"} size="sm" onClick={() => setOnlyUnread((v) => !v)}>
            فقط نخونده‌ها
          </Button>
          {unread > 0 && (
            <Button variant="ghost" size="sm" loading={busyAll} onClick={markAllRead}>
              همه خوانده شد
            </Button>
          )}
        </div>
      </div>
      <Input value={contactQuery} onChange={(e) => setContactQuery(e.target.value)} placeholder="جست‌وجوی اسم یا متن پیام" className="mt-3 h-9" />
      {allContacts.length < totalContacts && (
        <p className="mt-2 text-xs text-muted-foreground">
          نمایش {fa(allContacts.length)} پیام آخر از مجموع {fa(totalContacts)} پیام
        </p>
      )}
      {shownContacts.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{allContacts.length === 0 ? "هنوز پیامی نیومده." : "پیامی پیدا نشد."}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {shownContacts.map((c) => (
            <ContactCard
              key={c.id + ":" + (c.reply_at ?? 0)}
              contact={c}
              busyRead={busyId === c.id}
              onMarkRead={markRead}
              onReplySaved={replySaved}
            />
          ))}
        </ul>
      )}
      {cq === "" && allContacts.length < totalContacts && (
        <Button variant="outline" size="sm" loading={busyMoreContacts} onClick={loadMoreContacts} className="mt-3 w-full">
          نمایش بیشتر
        </Button>
      )}
    </div>
  )
}
