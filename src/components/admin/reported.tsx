"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { ItemArt } from "@/components/art/items"
import { fa } from "@/components/sofreh"
import { Button } from "@/components/ui/button"
import { ITEMS } from "@/lib/catalog"
import type { AdminItem } from "@/lib/db"
import { when } from "@/components/admin/common"

export function ReportedPage({ reported, totalReported }: { reported: AdminItem[]; totalReported: number }) {
  const router = useRouter()
  const [, startRefresh] = useTransition()
  const [moreReported, setMoreReported] = useState<AdminItem[]>([])
  const [busyMoreReported, setBusyMoreReported] = useState(false)
  const [busyReport, setBusyReport] = useState<string | null>(null)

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
    setBusyReport(id)
    await fetch("/api/admin/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, reported: false }) }).catch(() => null)
    setBusyReport(null)
    refresh()
  }

  const allReported = [...reported, ...moreReported]

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-xl font-bold">چیدنی‌های گزارش‌شده</h1>
        <span className="text-xs text-muted-foreground">{fa(allReported.length) + " از " + fa(totalReported) + " مورد"}</span>
      </div>
      {allReported.length === 0 ? (
        <p className="text-sm text-muted-foreground">موردی نیست.</p>
      ) : (
        <ul className="divide-y rounded-2xl border border-gold/40 bg-card">
          {allReported.map((it) => (
            <li key={it.id} className="flex items-center gap-3 px-3 py-2.5">
              <ItemArt kind={it.kind} className="w-8 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px]">
                  <span className="font-medium">{it.guest}</span>
                  <span className="text-muted-foreground"> · {ITEMS[it.kind]}</span>
                </p>
                <p className="truncate text-[11px] text-muted-foreground">
                  سفره‌ی {it.sofreh} · {when(it.created_at)}
                </p>
              </div>
              <Button variant="ghost" size="sm" loading={busyReport === it.id} onClick={() => dismissReported(it.id)}>
                نادیده گرفتن
              </Button>
            </li>
          ))}
        </ul>
      )}
      {allReported.length < totalReported && (
        <Button variant="outline" size="sm" loading={busyMoreReported} onClick={loadMoreReported} className="mt-3 w-full">
          نمایش بیشتر
        </Button>
      )}
    </div>
  )
}
