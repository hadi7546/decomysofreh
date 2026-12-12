"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { ItemArt } from "@/components/art/items"
import { fa } from "@/components/sofreh"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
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
    <Card>
      <CardHeader>
        <CardTitle>چیدنی‌های گزارش‌شده</CardTitle>
        <CardDescription>
          {totalReported === 0 ? "موردی برای بررسی نیست." : fa(allReported.length) + " از " + fa(totalReported) + " مورد"}
        </CardDescription>
      </CardHeader>
      <CardContent className="px-0">
        {allReported.length === 0 ? (
          <p className="px-6 text-sm text-muted-foreground">موردی نیست.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="ps-6">مهمون</TableHead>
                <TableHead>هدیه</TableHead>
                <TableHead>سفره</TableHead>
                <TableHead>زمان</TableHead>
                <TableHead className="pe-6 text-end">
                  <span className="sr-only">اقدام</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {allReported.map((it) => (
                <TableRow key={it.id}>
                  <TableCell className="ps-6 font-medium">{it.guest}</TableCell>
                  <TableCell>
                    <span className="flex items-center gap-2">
                      <ItemArt kind={it.kind} className="w-7 shrink-0" />
                      {ITEMS[it.kind]}
                      <Badge variant="destructive">گزارش‌شده</Badge>
                    </span>
                  </TableCell>
                  <TableCell>سفره‌ی {it.sofreh}</TableCell>
                  <TableCell className="text-muted-foreground">{when(it.created_at)}</TableCell>
                  <TableCell className="pe-6 text-end">
                    <Button variant="outline" size="sm" loading={busyReport === it.id} onClick={() => dismissReported(it.id)}>
                      نادیده گرفتن
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {allReported.length < totalReported && (
          <div className="px-6 pt-4">
            <Button variant="outline" size="sm" loading={busyMoreReported} onClick={loadMoreReported} className="w-full">
              نمایش بیشتر
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
