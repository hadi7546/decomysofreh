"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { ChevronLeft, Layers, Search } from "lucide-react"

import { fa } from "@/components/sofreh"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { AdminSofreh, SofrehFilter } from "@/lib/db"
import { cn } from "@/lib/utils"
import { DESIGN_TINT, FILTER_LABELS, designName, relativeTime, when } from "@/components/admin/common"
import { EmptyState, ProgressBar } from "@/components/admin/primitives"

export function SofrehsPage({ recent, totalSofrehs }: { recent: AdminSofreh[]; totalSofrehs: number }) {
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<SofrehFilter>("all")
  const [results, setResults] = useState<AdminSofreh[] | null>(null)
  const [searchTotal, setSearchTotal] = useState(0)
  const [searching, setSearching] = useState(false)

  // Server-side sofreh search (debounced). Empty query + "all" filter shows the
  // initial recent list as before; anything else searches all sofrehs.
  useEffect(() => {
    const qq = query.trim()
    if (qq === "" && filter === "all") {
      setResults(null)
      setSearchTotal(0)
      return
    }
    let cancelled = false
    setSearching(true)
    const t = setTimeout(async () => {
      const res = await fetch(`/api/admin/search?q=${encodeURIComponent(qq)}&filter=${filter}&limit=30&offset=0`).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (cancelled) return
      setSearching(false)
      if (!res?.ok || !data) return
      setResults(data.rows)
      setSearchTotal(data.total)
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [query, filter])

  async function loadMoreSofrehs() {
    const shown = results ?? recent
    setSearching(true)
    const res = await fetch(`/api/admin/search?q=${encodeURIComponent(query.trim())}&filter=${filter}&limit=30&offset=${shown.length}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setSearching(false)
    if (!res?.ok || !data) return
    setResults([...shown, ...data.rows])
    setSearchTotal(data.total)
  }

  const shownSofrehs = results ?? recent
  const maxItems = Math.max(1, ...shownSofrehs.map((s) => s.items))
  const hasMore = results === null ? recent.length < totalSofrehs : shownSofrehs.length < searchTotal

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جست‌وجوی اسم سفره"
              className="h-10 ps-9"
              aria-label="جست‌وجوی اسم سفره"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-lg border bg-muted/40 p-1" role="group" aria-label="فیلتر سفره‌ها">
            {(Object.keys(FILTER_LABELS) as SofrehFilter[]).map((f) => (
              <Button
                key={f}
                variant={filter === f ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn(filter === f && "bg-gold/15 font-bold text-gold hover:bg-gold/20")}
              >
                {FILTER_LABELS[f]}
              </Button>
            ))}
          </div>
          <span className="ms-auto inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
            <Layers className="size-4" />
            {searching
              ? "در حال جست‌وجو…"
              : results !== null
                ? fa(shownSofrehs.length) + " از " + fa(searchTotal) + " سفره"
                : fa(shownSofrehs.length) + " از " + fa(totalSofrehs) + " سفره"}
          </span>
        </div>
      </Card>

      {shownSofrehs.length === 0 ? (
        <Card className="p-4">
          <EmptyState
            title={results === null ? "هنوز سفره‌ای ساخته نشده" : "سفره‌ای پیدا نشد"}
            hint={results === null ? "اولین سفره که ساخته بشه اینجا میاد." : "اسم یا فیلتر رو عوض کن و دوباره امتحان کن."}
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          {/* Desktop table */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>سفره</TableHead>
                  <TableHead>طرح</TableHead>
                  <TableHead>چیدنی‌ها</TableHead>
                  <TableHead>صفحه‌ها</TableHead>
                  <TableHead>ساخته‌شده</TableHead>
                  <TableHead>آخرین فعالیت</TableHead>
                  <TableHead className="w-10" aria-label="مشاهده" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shownSofrehs.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="max-w-64">
                      <Link href={"/s/" + s.id} className="flex min-w-0 items-center gap-2.5 font-medium hover:text-gold">
                        <span className="grid size-9 shrink-0 place-items-center rounded-full border border-gold/25 bg-gold/10 text-sm font-extrabold text-gold">
                          {[...s.name.trim()][0] ?? "؟"}
                        </span>
                        <span className="truncate">سفره‌ی {s.name}</span>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={DESIGN_TINT[s.design]}>
                        {designName(s.design)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <span className="font-bold tabular-nums">{fa(s.items)}</span>
                        <ProgressBar value={s.items} max={maxItems} className="w-20" />
                      </div>
                    </TableCell>
                    <TableCell className="tabular-nums">{fa(s.pages)}</TableCell>
                    <TableCell className="text-muted-foreground" title={when(s.created_at)}>
                      {relativeTime(s.created_at)}
                    </TableCell>
                    <TableCell className="text-muted-foreground" title={when(s.last)}>
                      {relativeTime(s.last)}
                    </TableCell>
                    <TableCell>
                      <Link href={"/s/" + s.id} aria-label={"مشاهده‌ی سفره‌ی " + s.name} className="text-muted-foreground transition-colors hover:text-gold">
                        <ChevronLeft className="size-4" />
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile cards */}
          <ul className="divide-y md:hidden">
            {shownSofrehs.map((s) => (
              <li key={s.id}>
                <Link href={"/s/" + s.id} className="flex items-center gap-3 px-4 py-3 transition-colors active:bg-muted/50">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full border border-gold/25 bg-gold/10 font-extrabold text-gold">
                    {[...s.name.trim()][0] ?? "؟"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-sm font-medium">سفره‌ی {s.name}</span>
                      <Badge variant="outline" className={cn("shrink-0", DESIGN_TINT[s.design])}>
                        {designName(s.design)}
                      </Badge>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground" title={when(s.last)}>
                      {fa(s.items)} چیدنی
                      {s.pages > 1 && " · " + fa(s.pages) + " صفحه"} · آخرین فعالیت {relativeTime(s.last)}
                    </span>
                  </span>
                  <ChevronLeft className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>

          {hasMore && (
            <div className="border-t p-3">
              <Button variant="outline" size="sm" loading={searching} onClick={loadMoreSofrehs} className="w-full">
                نمایش بیشتر
              </Button>
            </div>
          )}
        </Card>
      )}
    </div>
  )
}
