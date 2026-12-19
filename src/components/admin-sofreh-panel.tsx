"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { ChevronDown, Mic, Paperclip, ShieldCheck } from "lucide-react"

import { CARPETS, ITEMS, type CarpetKey } from "@/lib/catalog"
import { fa } from "@/lib/format"
import { cn } from "@/lib/utils"

type AdminData = {
  id: string
  name: string
  design: string
  created_at: number
  last: number
  hideNames: boolean
  pages: number
  items: number
  guests: number
  voices: number
  files: number
  adminItems: number
  reported: number
  parent: { id: string; name: string } | null
  children: number
  descendants: number
  childRows: { id: string; name: string; username?: string; created_at: number; items: number; deleted: boolean }[]
  support: { total: number; unread: number }
  guestRows: { id: string; guest: string; kind: string; page: number; created_at: number; voice: boolean; file: boolean; reported: boolean }[]
  guestTotal: number
  recoveryEmail?: string
}

const whenFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Tehran",
})

// Admin-only overlay on guest/owner pages: the same per-sofreh data the
// admin panel shows. The endpoint 404s without a valid admin session,
// so guests and owners never see this (and the data is never in the
// page HTML or public payloads).
export function AdminSofrehPanel({ id }: { id: string }) {
  const [data, setData] = useState<AdminData | null>(null)
  const [open, setOpen] = useState(true)

  useEffect(() => {
    setData(null)
    const ctl = new AbortController()
    fetch("/api/admin/sofreh-data?id=" + encodeURIComponent(id), { cache: "no-store", signal: ctl.signal })
      .then(async (res) => {
        if (!res.ok) return
        const d = (await res.json().catch(() => null)) as AdminData | null
        if (!ctl.signal.aborted && d) setData(d)
      })
      .catch(() => {})
    return () => {
      ctl.abort()
    }
  }, [id])

  if (!data) return null

  const rows: [string, React.ReactNode][] = [
    ["سفره", "سفره‌ی " + data.name],
    ["طرح", CARPETS[data.design as CarpetKey] ?? "عکس دلخواه"],
    ["ساخته‌شده", whenFmt.format(data.created_at)],
    ["آخرین فعالیت", whenFmt.format(data.last)],
    ["چیدنی‌ها", fa(data.items)],
    ["مهمون‌ها", fa(data.guests)],
    ["صفحه‌ها", fa(data.pages)],
    ["پیام صوتی", fa(data.voices)],
    ["فایل ضمیمه", fa(data.files)],
    ["چیدنی ادمین", fa(data.adminItems)],
    ["گزارش‌شده", fa(data.reported)],
    ["اسم‌ها", data.hideNames ? "پنهان" : "آشکار"],
    ["ایمیل بازیابی", data.recoveryEmail ? <span dir="ltr">{data.recoveryEmail}</span> : "نداره"],
    [
      "از سفره‌ی",
      data.parent ? (
        <Link href={"/s/" + data.parent.id} prefetch={false} className="text-gold hover:underline">
          سفره‌ی {data.parent.name}
        </Link>
      ) : (
        "مستقیم"
      ),
    ],
    ["سفره‌های ساخته‌شده از این", fa(data.children) + " مستقیم، " + fa(data.descendants) + " با واسطه"],
    ["پیام پشتیبانی", fa(data.support.total) + (data.support.unread > 0 ? " (" + fa(data.support.unread) + " خوانده‌نشده)" : "")],
  ]

  return (
    <div dir="rtl" className="fixed bottom-24 start-3 z-50 w-[min(20rem,calc(100vw-1.5rem))] lg:bottom-4">
      <div className="overflow-hidden rounded-2xl border border-gold/40 bg-card/95 shadow-[0_18px_40px_-12px_rgb(0_0_0/70%)] backdrop-blur">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center gap-2 px-3.5 py-2.5 text-sm font-bold text-gold"
        >
          <ShieldCheck className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-start">دیتای ادمین، سفره‌ی {data.name}</span>
          <ChevronDown className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} />
        </button>
        {open && (
          <div className="max-h-[55dvh] overflow-y-auto border-t border-border/60 px-3.5 py-2.5">
            <dl className="space-y-1.5 text-[13px]">
              {rows.map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-3">
                  <dt className="shrink-0 text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 truncate text-end font-medium tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            {data.childRows.length > 0 && (
              <>
                <p className="mt-3 border-t border-border/60 pt-2.5 text-[13px] font-bold">
                  سفره‌هایی که از این سفره ساخته شدن ({fa(data.children)})
                </p>
                <ul className="mt-1.5 max-h-56 space-y-1 overflow-y-auto text-[13px]">
                  {data.childRows.map((c) => (
                    <li key={c.id}>
                      <Link
                        href={"/s/" + c.id}
                        prefetch={false}
                        className="block rounded-md px-1 py-1 hover:bg-muted/60"
                      >
                        <span className="block truncate font-medium">
                          سفره‌ی {c.name}
                          {c.deleted && <span className="text-destructive"> · حذف‌شده</span>}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {c.username && (
                            <>
                              <span dir="ltr">@{c.username}</span>
                              {" · "}
                            </>
                          )}
                          {fa(c.items)} چیدنی · {whenFmt.format(c.created_at)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
                {data.children > data.childRows.length && (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    و {fa(data.children - data.childRows.length)} تای دیگه
                  </p>
                )}
              </>
            )}
            {data.guestRows.length > 0 && (
              <>
                <p className="mt-3 border-t border-border/60 pt-2.5 text-[13px] font-bold">
                  مهمون‌ها ({fa(data.guestTotal)})
                </p>
                <ul className="mt-1.5 space-y-1 text-[13px]">
                  {data.guestRows.map((g) => (
                    <li key={g.id} className="flex items-center gap-1.5">
                      <span className="min-w-0 flex-1 truncate">
                        {g.guest}
                        <span className="text-muted-foreground">
                          {" · "}
                          {ITEMS[g.kind as keyof typeof ITEMS] ?? g.kind}
                          {data.pages > 1 && " · صفحه‌ی " + fa(g.page + 1)}
                          {g.reported && " · گزارش‌شده"}
                        </span>
                      </span>
                      {g.voice && <Mic className="size-3.5 shrink-0 text-muted-foreground" aria-label="پیام صوتی داره" />}
                      {g.file && <Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-label="فایل ضمیمه داره" />}
                      <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">{whenFmt.format(g.created_at)}</span>
                    </li>
                  ))}
                </ul>
                {data.guestTotal > data.guestRows.length && (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {fa(data.guestRows.length)} از {fa(data.guestTotal)} چیدنی نشون داده می‌شه.
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
