"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { fa } from "@/components/sofreh"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { ContactMessage } from "@/lib/db"
import { cn } from "@/lib/utils"
import { when } from "@/components/admin/common"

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

  const allContacts = [...contacts, ...moreContacts]
  const cq = contactQuery.trim()
  const shownContacts = allContacts.filter((c) => (!onlyUnread || !c.read) && (cq === "" || c.contact.includes(cq) || c.message.includes(cq)))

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
            <li key={c.id} className={cn("rounded-2xl border bg-card p-4", c.read ? "opacity-70" : "border-gold/40")}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 text-sm text-muted-foreground">
                  <span className="text-foreground">{c.contact || "بی‌نام"}</span>
                  <span className="mx-2">·</span>
                  {when(c.created_at)}
                </div>
                <Button variant="ghost" size="sm" loading={busyId === c.id} onClick={() => markRead(c.id, !c.read)}>
                  {c.read ? "نخونده" : "خونده شد"}
                </Button>
              </div>
              <p className="mt-2 text-[15px] leading-7 whitespace-pre-wrap">{c.message}</p>
            </li>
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
