"use client"
import { useEffect, useState } from "react"
import { ChevronDown, Search, Users } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { fa } from "@/lib/format"
import { SectionCard } from "@/components/admin/primitives"

type User = { id: string; names: string[]; usernames?: string[]; sofrehs: number; items: number; voice: number; support: number; firstAt: number; lastAt: number; deleted: number }
type Detail = { sofrehs: { id: string; name: string; username?: string | null; createdAt: number; deleted: boolean; items: number; voice: number }[]; support: { message: string; createdAt: number; read: boolean }[] }

export function UsersPage() {
  const [q, setQ] = useState("")
  const [users, setUsers] = useState<User[] | null>(null)
  const [total, setTotal] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)

  useEffect(() => {
    const t = setTimeout(async () => {
      const res = await fetch("/api/admin/users?limit=50&q=" + encodeURIComponent(q.trim())).catch(() => null)
      const d = await res?.json().catch(() => null)
      if (res?.ok) { setUsers(d.users ?? []); setTotal(d.total ?? 0) } else setUsers([])
    }, 300)
    return () => clearTimeout(t)
  }, [q])

  async function toggle(u: User) {
    if (open === u.id) { setOpen(null); return }
    setOpen(u.id); setDetail(null)
    const res = await fetch("/api/admin/users?id=" + u.id).catch(() => null)
    const d = await res?.json().catch(() => null)
    if (res?.ok) setDetail(d)
  }

  return (
    <div className="space-y-4">
      <SectionCard title="کاربرها" description="هر کاربر یعنی یه مرورگر؛ سفره‌هاش، چیدنی‌های دریافتی و پیام‌های پشتیبانی‌ش کنار همن.">
        <div className="relative mb-4">
          <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجوی اسم یا نام کاربری…" className="ps-9" />
        </div>
        <p className="mb-3 text-xs text-muted-foreground">{fa(total)} کاربر{q.trim() ? " با این اسم" : ""}</p>
        {users == null ? <Spinner /> : users.length === 0 ? <p className="text-sm text-muted-foreground">کاربری پیدا نشد.</p> : (
          <div className="divide-y">
            {users.map((u) => (
              <div key={u.id} className="py-3">
                <button type="button" onClick={() => toggle(u)} className="flex w-full flex-wrap items-center gap-2 text-start text-sm">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full border bg-muted/40"><Users className="size-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{u.names.join("، ")}{!!u.usernames?.length && <span dir="ltr" className="ms-2 text-xs font-normal text-muted-foreground">@{u.usernames.join(", @")}</span>}</span>
                    <span className="block text-xs text-muted-foreground">آخرین سفره: {new Date(u.lastAt).toLocaleDateString("fa-IR")}</span>
                  </span>
                  <Badge variant="outline">{fa(u.sofrehs)} سفره</Badge>
                  <Badge variant="outline">{fa(u.items)} چیدنی</Badge>
                  {!!u.voice && <Badge variant="outline">{fa(u.voice)} ویس</Badge>}
                  {!!u.support && <Badge>{fa(u.support)} پیام پشتیبانی</Badge>}
                  {!!u.deleted && <Badge variant="destructive">{fa(u.deleted)} حذف‌شده</Badge>}
                  <ChevronDown className={`size-4 transition ${open === u.id ? "rotate-180" : ""}`} />
                </button>
                {open === u.id && (
                  <div className="mt-3 space-y-3 rounded-xl border bg-muted/20 p-3 text-sm">
                    {!detail ? <Spinner /> : (<>
                      <div className="space-y-1.5">
                        {detail.sofrehs.map((s) => (
                          <div key={s.id} className="flex flex-wrap items-center gap-2">
                            <a href={"/s/" + s.id} target="_blank" rel="noreferrer" className="font-bold underline-offset-4 hover:underline">{s.name}</a>{s.username && <span dir="ltr" className="text-xs text-muted-foreground">@{s.username}</span>}
                            <span className="text-xs text-muted-foreground">{new Date(s.createdAt).toLocaleDateString("fa-IR")} · {fa(s.items)} چیدنی{!!s.voice && ` · ${fa(s.voice)} ویس`}</span>
                            {s.deleted && <Badge variant="destructive">حذف‌شده</Badge>}
                          </div>
                        ))}
                      </div>
                      {!!detail.support.length && (
                        <div className="space-y-1.5 border-t pt-3">
                          <p className="text-xs font-bold text-muted-foreground">پیام‌های پشتیبانی</p>
                          {detail.support.map((m, i) => (
                            <p key={i} className="text-sm">{m.message} <span className="text-xs text-muted-foreground">({new Date(m.createdAt).toLocaleDateString("fa-IR")})</span></p>
                          ))}
                        </div>
                      )}
                    </>)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  )
}
