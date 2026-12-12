"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { CheckCheck, ShieldAlert } from "lucide-react"

import { ItemArt } from "@/components/art/items"
import { fa } from "@/lib/format"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ITEMS } from "@/lib/catalog"
import type { AdminItem } from "@/lib/db"
import { relativeTime, useIsDesktop, when } from "@/components/admin/common"
import { EmptyState, SectionCard } from "@/components/admin/primitives"

export function ReportedPage({ reported, totalReported }: { reported: AdminItem[]; totalReported: number }) {
  const router = useRouter()
  const [, startRefresh] = useTransition()
  const [moreReported, setMoreReported] = useState<AdminItem[]>([])
  const [busyMoreReported, setBusyMoreReported] = useState(false)
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const isDesktop = useIsDesktop()

  const refresh = () => startRefresh(() => router.refresh())

  async function loadMoreReported() {
    setBusyMoreReported(true)
    const res = await fetch(`/api/admin/more?kind=reported&limit=30&offset=${reported.length + moreReported.length}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyMoreReported(false)
    if (!res?.ok || !data) return
    setMoreReported([...moreReported, ...data.rows])
  }

  async function dismissReported(id: string) {
    // Optimistic: row leaves instantly; a full router.refresh() re-rendered
    // the whole page on the busy server for one dismissal.
    setDismissed((d) => new Set(d).add(id))
    const res = await fetch("/api/admin/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, reported: false }) }).catch(() => null)
    if (!res?.ok) {
      setDismissed((d) => {
        const next = new Set(d)
        next.delete(id)
        return next
      })
      refresh()
    }
  }

  const allReported = [...reported, ...moreReported].filter((it) => !dismissed.has(it.id))
  const remaining = Math.max(0, totalReported - dismissed.size)

  return (
    <div className="space-y-4">
      <div
        className={
          "flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm " +
          (remaining > 0 ? "border-primary/40 bg-primary/5" : "border-emerald-400/30 bg-emerald-400/5")
        }
      >
        <span className={"grid size-10 shrink-0 place-items-center rounded-lg border " + (remaining > 0 ? "border-primary/40 bg-primary/10 text-primary" : "border-emerald-400/30 bg-emerald-400/10 text-emerald-300")}>
          {remaining > 0 ? <ShieldAlert className="size-5" /> : <CheckCheck className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-bold">{remaining > 0 ? fa(remaining) + " چیدنی گزارش‌شده منتظر بررسیه" : "گزارش بررسی‌نشده‌ای نیست"}</p>
          <p className="text-xs text-muted-foreground">
            {remaining > 0 ? "اگه موردی مشکلی نداره، نادیده‌ش بگیر تا از این فهرست بره." : "همه‌ی گزارش‌ها رسیدگی شدن."}
          </p>
        </div>
        <Badge variant={remaining > 0 ? "destructive" : "success"}>
          {fa(allReported.length)} از {fa(remaining)} مورد
        </Badge>
      </div>

      <SectionCard title="چیدنی‌های گزارش‌شده" description="جدیدترین گزارش‌ها اول میان" contentClassName="px-0 pb-0">
        {allReported.length === 0 ? (
          <div className="px-5 pb-5">
            <EmptyState title="موردی نیست" hint="چیدنی گزارش‌شده‌ای برای بررسی وجود نداره." />
          </div>
        ) : (
          <>
            {isDesktop ? (
            <div>
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>چیدنی</TableHead>
                    <TableHead>مهمون</TableHead>
                    <TableHead>سفره</TableHead>
                    <TableHead>زمان</TableHead>
                    <TableHead className="text-end">اقدام</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {allReported.map((it) => (
                    <TableRow key={it.id}>
                      <TableCell>
                        <span className="flex items-center gap-2.5">
                          <span className="grid size-10 shrink-0 place-items-center rounded-lg border bg-muted/40">
                            <ItemArt kind={it.kind} className="w-7" />
                          </span>
                          <span className="font-medium">{ITEMS[it.kind]}</span>
                        </span>
                      </TableCell>
                      <TableCell>{it.guest}</TableCell>
                      <TableCell>
                        <Link href={"/s/" + it.sofrehId} prefetch={false} className="hover:text-gold">
                          سفره‌ی {it.sofreh}
                        </Link>
                      </TableCell>
                      <TableCell className="text-muted-foreground" title={when(it.created_at)}>
                        {relativeTime(it.created_at)}
                      </TableCell>
                      <TableCell className="text-end">
                        <Button variant="outline" size="sm" onClick={() => dismissReported(it.id)}>
                          نادیده گرفتن
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            ) : (
            <ul className="divide-y">
              {allReported.map((it) => (
                <li key={it.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg border bg-muted/40">
                    <ItemArt kind={it.kind} className="w-7" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">
                      <span className="font-medium">{it.guest}</span>
                      <span className="text-muted-foreground"> · {ITEMS[it.kind]}</span>
                    </span>
                    <Link href={"/s/" + it.sofrehId} prefetch={false} className="block truncate text-xs text-muted-foreground" title={when(it.created_at)}>
                      سفره‌ی {it.sofreh} · {relativeTime(it.created_at)}
                    </Link>
                  </span>
                  <Button variant="outline" size="sm" onClick={() => dismissReported(it.id)}>
                    نادیده گرفتن
                  </Button>
                </li>
              ))}
            </ul>
            )}
          </>
        )}
        {allReported.length < remaining && (
          <div className="border-t p-3">
            <Button variant="outline" size="sm" loading={busyMoreReported} onClick={loadMoreReported} className="w-full">
              نمایش بیشتر
            </Button>
          </div>
        )}
      </SectionCard>
    </div>
  )
}
