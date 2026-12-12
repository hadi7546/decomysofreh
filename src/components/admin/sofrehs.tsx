"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { ExternalLinkIcon, SearchIcon } from "lucide-react"

import { fa } from "@/components/sofreh"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { AdminSofreh, SofrehFilter } from "@/lib/db"
import { cn } from "@/lib/utils"
import { FILTER_LABELS, designName, when } from "@/components/admin/common"

export function SofrehsPage({
  recent,
  totalSofrehs,
  initialQuery = "",
}: {
  recent: AdminSofreh[]
  totalSofrehs: number
  initialQuery?: string
}) {
  const [query, setQuery] = useState(initialQuery)
  const [filter, setFilter] = useState<SofrehFilter>("all")
  const [results, setResults] = useState<AdminSofreh[] | null>(null)
  const [searchTotal, setSearchTotal] = useState(0)
  const [searching, setSearching] = useState(false)

  // Header search lands here with ?q=; keep the toolbar in sync with it.
  useEffect(() => setQuery(initialQuery), [initialQuery])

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
  const total = results === null ? totalSofrehs : searchTotal
  const canLoadMore = results === null ? recent.length < totalSofrehs : shownSofrehs.length < searchTotal

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm">
          <SearchIcon className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جست‌وجوی اسم سفره…"
            aria-label="جست‌وجوی اسم سفره"
            className="ps-8"
          />
        </div>
        <div role="group" aria-label="فیلتر سفره‌ها" className="inline-flex w-fit items-center justify-center rounded-lg bg-muted p-[3px] text-muted-foreground">
          {(Object.keys(FILTER_LABELS) as SofrehFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                "inline-flex h-7 cursor-pointer items-center justify-center rounded-md px-2.5 text-sm font-medium whitespace-nowrap transition-[color,box-shadow] hover:text-foreground",
                filter === f && "bg-background text-foreground shadow-sm dark:bg-input/30",
              )}
            >
              {FILTER_LABELS[f]}
            </button>
          ))}
        </div>
        <span className="ms-auto text-sm text-muted-foreground tabular-nums">
          {fa(shownSofrehs.length)} از {fa(total)} سفره
        </span>
      </div>

      <div className="overflow-hidden rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="ps-4">سفره</TableHead>
              <TableHead>طرح</TableHead>
              <TableHead>چیدنی</TableHead>
              <TableHead>صفحه</TableHead>
              <TableHead>ساخته‌شده</TableHead>
              <TableHead>آخرین فعالیت</TableHead>
              <TableHead className="pe-4 text-end">
                <span className="sr-only">مشاهده</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shownSofrehs.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="ps-4">
                  <div className="flex items-center gap-3">
                    <Avatar className="size-8">
                      <AvatarFallback>{s.name.slice(0, 1)}</AvatarFallback>
                    </Avatar>
                    <Link href={"/s/" + s.id} className="font-medium hover:underline">
                      سفره‌ی {s.name}
                    </Link>
                    {s.pages > 1 && <Badge variant="secondary">{fa(s.pages)} صفحه</Badge>}
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant="outline">{designName(s.design)}</Badge>
                </TableCell>
                <TableCell className="tabular-nums">{fa(s.items)}</TableCell>
                <TableCell className="tabular-nums">{fa(s.pages)}</TableCell>
                <TableCell className="text-muted-foreground">{when(s.created_at)}</TableCell>
                <TableCell className="text-muted-foreground">{when(s.last)}</TableCell>
                <TableCell className="pe-4 text-end">
                  <Button variant="ghost" size="icon" className="size-8" render={<Link href={"/s/" + s.id} aria-label={"مشاهده‌ی سفره‌ی " + s.name} />}>
                    <ExternalLinkIcon />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {shownSofrehs.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  {results === null ? "هنوز سفره‌ای ساخته نشده." : "سفره‌ای پیدا نشد."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between px-2">
        <p className="text-sm text-muted-foreground tabular-nums">
          نمایش {fa(shownSofrehs.length)} از {fa(total)} سفره
        </p>
        {canLoadMore && (
          <Button variant="outline" size="sm" loading={searching} onClick={loadMoreSofrehs}>
            نمایش بیشتر
          </Button>
        )}
      </div>
    </div>
  )
}
