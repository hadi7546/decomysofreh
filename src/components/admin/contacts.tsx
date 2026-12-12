"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { SearchIcon } from "lucide-react"

import { fa } from "@/components/sofreh"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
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
    <li><Card className={cn("gap-0 py-0", c.read && "opacity-70")}><CardContent className="p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar className="size-9">
            <AvatarFallback>{(c.contact || "؟").slice(0, 1)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
              {c.contact || "بی‌نام"}
              {!c.read && <Badge variant="secondary">نخونده</Badge>}
              {c.reply && <Badge variant="outline">جواب داده‌شده</Badge>}
              {!c.can_reply && <Badge variant="outline">بدون جواب داخل اپ</Badge>}
            </p>
            <p className="text-xs text-muted-foreground">{when(c.created_at)}</p>
          </div>
        </div>
        <Button variant="ghost" size="sm" loading={busyRead} onClick={() => onMarkRead(c.id, !c.read)}>
          {c.read ? "نخونده" : "خونده شد"}
        </Button>
      </div>
      <p className="mt-4 text-sm leading-7 whitespace-pre-wrap">{c.message}</p>

      {c.can_reply ? (
        <div className="mt-6 border-t pt-6">
          {c.reply && (
            <div className="mb-4 rounded-lg border bg-muted/50 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-medium">جواب تو</p>
                {c.reply_at && <p className="text-xs text-muted-foreground">{when(c.reply_at)}</p>}
              </div>
              <p className="mt-2 text-sm leading-7 whitespace-pre-wrap">{c.reply}</p>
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
        <p className="mt-6 border-t pt-4 text-sm text-muted-foreground">
          این پیام قبل از راه‌اندازی جواب داخل اپ اومده و داخل اپ نمی‌شه جوابش رو داد.
        </p>
      )}
      </CardContent></Card>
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
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm">
          <SearchIcon className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={contactQuery} onChange={(e) => setContactQuery(e.target.value)} placeholder="جست‌وجوی اسم یا متن پیام…" aria-label="جست‌وجوی اسم یا متن پیام" className="ps-8" />
        </div>
        <Button variant={onlyUnread ? "secondary" : "outline"} size="sm" aria-pressed={onlyUnread} onClick={() => setOnlyUnread((v) => !v)}>
          فقط نخونده‌ها
          {unread > 0 && <Badge variant="secondary">{fa(unread)}</Badge>}
        </Button>
        {unread > 0 && (
          <Button variant="outline" size="sm" loading={busyAll} onClick={markAllRead}>
            همه خوانده شد
          </Button>
        )}
        <span className="ms-auto text-sm text-muted-foreground tabular-nums">
          {fa(shownContacts.length)} پیام{unread > 0 && " · " + fa(unread) + " نخونده"}
        </span>
      </div>
      {allContacts.length < totalContacts && (
        <p className="mt-2 text-xs text-muted-foreground">
          نمایش {fa(allContacts.length)} پیام آخر از مجموع {fa(totalContacts)} پیام
        </p>
      )}
      {shownContacts.length === 0 ? (
        <p className="text-sm text-muted-foreground">{allContacts.length === 0 ? "هنوز پیامی نیومده." : "پیامی پیدا نشد."}</p>
      ) : (
        <ul className="space-y-4">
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
        <Button variant="outline" size="sm" loading={busyMoreContacts} onClick={loadMoreContacts} className="w-full">
          نمایش بیشتر
        </Button>
      )}
    </div>
  )
}
