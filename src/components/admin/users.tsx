"use client"
import { useAdminApp } from "./app"
import { useEffect, useState } from "react"
import { ChevronDown, Search, Users } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { fa } from "@/lib/format"
import { SectionCard } from "@/components/admin/primitives"

type User = { id: string; names: string[]; usernames?: string[]; sofrehs: number; items: number; voice: number; support: number; firstAt: number; lastAt: number; deleted: number }
type Detail = { orderCodes?: string[]; sofrehs: { id: string; name: string; username?: string | null; createdAt: number; deleted: boolean; items: number; voice: number }[]; support: { message: string; createdAt: number; read: boolean }[] }

export function UsersPage() {
  const { filter, navigate, route } = useAdminApp()
  useEffect(() => {
    if (route !== "users" || !filter.startsWith("find:")) return
    setQ(filter.slice(5))
    setOffset(0)
    setOpen(null)
  }, [filter,route])
  const [q, setQ] = useState("")
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(false)
  const [users, setUsers] = useState<User[] | null>(null)
  const [total, setTotal] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)

  const [searchFailed, setSearchFailed] = useState(false)
  const [detailFailed, setDetailFailed] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const ctl = new AbortController()
    setLoading(true)
    const timer = setTimeout(async () => {
      const res = await fetch("/api/admin/users?limit=50&offset=" + offset + "&q=" + encodeURIComponent(q.trim()), { signal: ctl.signal }).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (ctl.signal.aborted) return
      setLoading(false)
      setSearchFailed(!res?.ok || !data)
      if (res?.ok && data) {
        setUsers(data.users ?? [])
        setTotal(data.total ?? 0)
      }
    }, q.trim() && !offset ? 300 : 0)
    return () => { clearTimeout(timer); ctl.abort() }
  }, [q, retry, offset])

  useEffect(() => {
    if (!open) return
    const ctl = new AbortController()
    fetch("/api/admin/users?id=" + encodeURIComponent(open), { signal: ctl.signal })
      .then(res => res.ok ? res.json() : null)
      .catch(() => null)
      .then(data => {
        if (ctl.signal.aborted) return
        setDetailFailed(!data)
        setDetail(data)
      })
    return () => ctl.abort()
  }, [open])

  function toggle(u: User) {
    setOpen(open === u.id ? null : u.id)
    setDetail(null)
    setDetailFailed(false)
  }

  return (
    <div className="space-y-4">
      <SectionCard title="فهرست کاربران" description="هر مرورگر یک کاربر است. برای دیدن سفره‌ها و پیام‌های پشتیبانی روی نام کاربر بزنید.">
        <div className="relative mb-4">
          <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} type="search" aria-label="جست‌وجوی کاربر" onChange={(e) => { setQ(e.target.value); setOffset(0); setOpen(null) }} placeholder="جست‌وجوی اسم یا نام کاربری…" className="ps-9" />
        </div>
        <p className="mb-3 text-xs text-muted-foreground">{fa(total)} کاربر{q.trim() ? " با این اسم" : ""}</p>
        {loading ? <Spinner /> : searchFailed ? <button className="text-sm text-destructive" onClick={() => setRetry(n => n + 1)}>دریافت کاربران انجام نشد. تلاش دوباره</button> : users == null ? <Spinner /> : users.length === 0 ? <p className="text-sm text-muted-foreground">کاربری پیدا نشد.</p> : (
          <div className="divide-y">
            {users.map((u) => (
              <div key={u.id} className="py-3">
                <button type="button" aria-expanded={open === u.id} onClick={() => toggle(u)} className="flex w-full flex-wrap items-center gap-2 text-start text-sm">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent font-bold text-gold">{u.names[0]?.[0] || <Users className="size-4" />}</span>
                  <span className="min-w-28 flex-1">
                    <span className="block truncate font-bold">{u.names.join("، ")}{!!u.usernames?.length && <span dir="ltr" className="ms-2 text-xs font-normal text-muted-foreground">@{u.usernames.join(", @")}</span>}</span>
                    <span className="block text-xs text-muted-foreground">آخرین سفره: {new Date(u.lastAt).toLocaleDateString("fa-IR")}</span>
                  </span>
                  <ChevronDown className={`size-4 transition sm:order-last ${open === u.id ? "rotate-180" : ""}`} />
                  <span className="flex flex-wrap gap-1.5 max-sm:w-full max-sm:ps-11">
                  <Badge variant="outline">{fa(u.sofrehs)} سفره</Badge>
                  <Badge variant="outline">{fa(u.items)} چیدنی</Badge>
                  {!!u.voice && <Badge variant="outline">{fa(u.voice)} ویس</Badge>}
                  {!!u.support && <Badge>{fa(u.support)} پیام پشتیبانی</Badge>}
                  {!!u.deleted && <Badge variant="destructive">{fa(u.deleted)} حذف‌شده</Badge>}
                  </span>
                </button>
                {open === u.id && (
                  <div className="mt-3 space-y-3 rounded-xl border bg-muted/20 p-3 text-sm">
                    {detailFailed ? <p className="text-destructive">دریافت جزئیات انجام نشد.</p> : !detail ? <Spinner /> : (<>
                      <div className="space-y-1.5">
                        {detail.sofrehs.map((s) => (
                          <div key={s.id} className="flex flex-wrap items-center gap-2">
                            <a href={"/s/" + s.id} target="_blank" rel="noreferrer" className="font-bold underline-offset-4 hover:underline">{s.name}</a>{s.username && <span dir="ltr" className="text-xs text-muted-foreground">@{s.username}</span>}
                            <span className="text-xs text-muted-foreground">{new Date(s.createdAt).toLocaleDateString("fa-IR")} · {fa(s.items)} چیدنی{!!s.voice && ` · ${fa(s.voice)} ویس`}</span>
                            {s.deleted && <Badge variant="destructive">حذف‌شده</Badge>}
                          </div>
                        ))}
                      </div>
                      {!!detail.orderCodes?.length && <div className="flex flex-wrap items-center gap-2">
                        <span>آخرین سفارش‌های این سفره‌ها</span>
                        {detail.orderCodes.map(code => <Button key={code} size="sm" variant="outline" onClick={() => navigate("paid", null, "find:"+code)}>{code}</Button>)}
                      </div>}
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
        {total > 50 && (
          <div className="mt-4 flex items-center justify-between gap-2 border-t pt-3">
            <Button variant="outline" disabled={loading || offset === 0} onClick={() => { setOpen(null); setOffset(offset - 50) }}>قبلی</Button>
            <span className="text-sm" role="status">صفحهٔ {fa(offset / 50 + 1)} از {fa(Math.ceil(total / 50))}</span>
            <Button variant="outline" disabled={loading || offset + 50 >= total} onClick={() => { setOpen(null); setOffset(offset + 50) }}>بعدی</Button>
          </div>
        )}
      </SectionCard>
    </div>
  )
}
