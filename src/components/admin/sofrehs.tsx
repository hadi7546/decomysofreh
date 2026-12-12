"use client"

import Link from "next/link"
import { useEffect, useState } from "react"

import { fa } from "@/components/sofreh"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { AdminSofreh, SofrehFilter } from "@/lib/db"
import { FILTER_LABELS, designName, when } from "@/components/admin/common"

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

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">سفره‌ها</h1>
        <span className="text-xs text-muted-foreground">{results !== null ? fa(shownSofrehs.length) + " از " + fa(searchTotal) + " سفره" : fa(recent.length) + " سفره"}</span>
      </div>
      <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="جست‌وجوی اسم سفره" className="h-9" />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {(Object.keys(FILTER_LABELS) as SofrehFilter[]).map((f) => (
          <Button key={f} variant={filter === f ? "secondary" : "ghost"} size="sm" onClick={() => setFilter(f)}>
            {FILTER_LABELS[f]}
          </Button>
        ))}
      </div>
      {shownSofrehs.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{results === null ? "هنوز سفره‌ای ساخته نشده." : "سفره‌ای پیدا نشد."}</p>
      ) : (
        <>
          <h2 className="mt-4 text-base font-bold">سفره‌های اخیر</h2>
          <ul className="mt-3 divide-y rounded-2xl border bg-card">
          {shownSofrehs.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Link href={"/s/" + s.id} className="truncate font-medium hover:text-gold">
                    سفره‌ی {s.name}
                  </Link>
                  {s.pages > 1 && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{fa(s.pages)} صفحه</span>}
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {designName(s.design)} · ساخته‌شده {when(s.created_at)}
                </p>
              </div>
              <div className="shrink-0 text-end">
                <p className="text-sm tabular-nums">{fa(s.items)} چیدنی</p>
                <p className="text-[11px] text-muted-foreground">آخرین: {when(s.last)}</p>
              </div>
            </li>
          ))}
          </ul>
        </>
      )}
      {(results === null ? recent.length < totalSofrehs : shownSofrehs.length < searchTotal) && (
        <Button variant="outline" size="sm" loading={searching} onClick={loadMoreSofrehs} className="mt-3 w-full">
          نمایش بیشتر
        </Button>
      )}
    </div>
  )
}
