"use client"
import { useEffect, useState } from "react"
import { KeyRound, MailCheck, Search } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { fa } from "@/lib/format"
import { SectionCard, StatCard } from "@/components/admin/primitives"

type Row = { id: string; name: string; username?: string | null; email: string; enrolledAt: number; deleted: boolean }
type Data = { enrolled: number; sofrehs: number; total: number; rows: Row[] }

export function RecoveryPage() {
  const [q, setQ] = useState("")
  const [offset, setOffset] = useState(0)
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const ctl = new AbortController()
    setLoading(true)
    const timer = setTimeout(async () => {
      const res = await fetch("/api/admin/recovery?limit=50&offset=" + offset + "&q=" + encodeURIComponent(q.trim()), { signal: ctl.signal }).catch(() => null)
      const body = await res?.json().catch(() => null)
      if (ctl.signal.aborted) return
      setLoading(false)
      setFailed(!res?.ok || !body)
      if (res?.ok && body) setData(body)
    }, q.trim() && !offset ? 300 : 0)
    return () => { clearTimeout(timer); ctl.abort() }
  }, [q, offset, retry])

  const percent = data && data.sofrehs > 0 ? Math.round((data.enrolled / data.sofrehs) * 1000) / 10 : 0

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="سفره‌های دارای ایمیل بازیابی" value={data ? fa(data.enrolled) : "…"} icon={MailCheck} tone={2} />
        <StatCard label="سهم از همه‌ی سفره‌ها" value={data ? fa(percent) + "٪" : "…"} icon={KeyRound} tone={4}
          hint={data ? `از ${fa(data.sofrehs)} سفره` : undefined} />
      </div>
      <SectionCard title="ایمیل‌های بازیابی رمز" description="ایمیل‌ها ماسک‌شده‌اند و کد بازیابی هیچ‌وقت اینجا دیده نمی‌شود.">
        <div className="relative mb-4">
          <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} type="search" aria-label="جست‌وجوی نام کاربری" onChange={(e) => { setQ(e.target.value); setOffset(0) }} placeholder="جست‌وجوی نام کاربری یا اسم سفره…" className="ps-9" />
        </div>
        <p className="mb-3 text-xs text-muted-foreground">{data ? fa(data.total) : "…"} سفره{q.trim() ? " با این اسم" : " ایمیل بازیابی دارد"}</p>
        {loading && !data ? <Spinner /> : failed ? (
          <button className="text-sm text-destructive" onClick={() => setRetry(n => n + 1)}>دریافت فهرست انجام نشد. تلاش دوباره</button>
        ) : !data ? <Spinner /> : data.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">سفره‌ای پیدا نشد.</p>
        ) : (
          <div className="divide-y">
            {data.rows.map((row) => (
              <div key={row.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent font-bold text-gold">{row.name?.[0] || "؟"}</span>
                <span className="min-w-28 flex-1">
                  <span className="block truncate font-bold">
                    <a href={"/s/" + row.id} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">سفره‌ی {row.name}</a>
                    {row.username && <> <span dir="ltr" className="text-xs font-normal text-muted-foreground">@{row.username}</span></>}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    ثبت ایمیل: {new Date(row.enrolledAt).toLocaleDateString("fa-IR")}
                  </span>
                </span>
                <span dir="ltr" className="text-xs text-muted-foreground">{row.email}</span>
                {row.deleted && <Badge variant="destructive">حذف‌شده</Badge>}
              </div>
            ))}
          </div>
        )}
        {data && data.total > 50 && (
          <div className="mt-4 flex items-center justify-between gap-2 border-t pt-3">
            <Button variant="outline" disabled={loading || offset === 0} onClick={() => setOffset(offset - 50)}>قبلی</Button>
            <span className="text-xs text-muted-foreground">{fa(offset + 1)} تا {fa(Math.min(offset + 50, data.total))} از {fa(data.total)}</span>
            <Button variant="outline" disabled={loading || offset + 50 >= data.total} onClick={() => setOffset(offset + 50)}>بعدی</Button>
          </div>
        )}
      </SectionCard>
    </div>
  )
}
