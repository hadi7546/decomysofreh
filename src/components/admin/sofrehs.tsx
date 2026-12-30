"use client"

import { useAdminApp } from "./app"
import Link from "next/link"
import { Fragment, memo, useEffect, useRef, useState } from "react"
import { ChevronDown, ChevronLeft, EyeOff, Layers, Mic, Paperclip, Search, Trash2, Users } from "lucide-react"

import { fa } from "@/lib/format"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ITEMS } from "@/lib/catalog"
import type { AdminGuest, AdminSofreh, SofrehFilter } from "@/lib/types"
import { cn } from "@/lib/utils"
import { DESIGN_TINT, FILTER_LABELS, designName, relativeTime, useIsDesktop, when } from "@/components/admin/common"
import { EmptyState, ProgressBar } from "@/components/admin/primitives"

type GuestsState = { rows: AdminGuest[]; total: number } | "loading" | "error"

const SearchBox = memo(function SearchBox({ initial, onQuery }: { initial: string; onQuery: (q: string) => void }) {
  const [value, setValue] = useState(initial)
  useEffect(() => {
    const timer = setTimeout(() => onQuery(value), value ? 140 : 0)
    return () => clearTimeout(timer)
  }, [value, onQuery])
  return (
    <div className="relative w-full sm:min-w-56 sm:flex-1">
      <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={e => setValue(e.target.value)}
        type="search"
        placeholder="نام سفره، نام کاربری یا شناسه"
        className="h-10 ps-9"
        aria-label="نام سفره، نام کاربری یا شناسه"
      />
    </div>
  )
})

export function SofrehsPage({ recent, totalSofrehs }: { recent: AdminSofreh[]; totalSofrehs: number }) {
  const isDesktop = useIsDesktop()
  const { filter: target, route } = useAdminApp()
  const initial = target.startsWith("find:") ? target.slice(5) : ""
  const [query, setQuery] = useState(initial)
  useEffect(() => {
    if (route !== "sofrehs") return
    setQuery(initial)
    setFilter(target === "reported" ? "reported" : "all")
    setShowDeleted(false)
  }, [route, target, initial])
  const [filter, setFilter] = useState<SofrehFilter>("all")
  // Owner-deleted sofrehs stay hidden unless explicitly shown.
  const [showDeleted, setShowDeleted] = useState(false)
  const [results, setResults] = useState<AdminSofreh[] | null>(null)
  const [searchTotal, setSearchTotal] = useState(0)
  const [failed, setFailed] = useState(false)
  const [searching, setSearching] = useState(false)
  // Expanded guest list per sofreh (names stay visible here even when the
  // owner hid them on the guest page)
  const [openId, setOpenId] = useState<string | null>(null)
  const [guests, setGuests] = useState<Record<string, GuestsState>>({})
  // Repeat searches (retyping a name, paging back) answer from a
  // 60s client cache instead of another server aggregate; in-flight
  // requests are aborted when a newer query supersedes them.
  const searchCache = useRef(new Map<string, { at: number; total: number; rows: AdminSofreh[] }>())
  const searchAbort = useRef<AbortController | null>(null)
  const cachedSearch = (key: string) => {
    const hit = searchCache.current.get(key)
    return hit && Date.now() - hit.at < 60_000 ? hit : null
  }

  async function toggleGuests(id: string) {
    if (openId === id) return setOpenId(null)
    setOpenId(id)
    if (guests[id] && guests[id] !== "error") return
    setGuests((g) => ({ ...g, [id]: "loading" }))
    const res = await fetch(`/api/admin/guests?id=${encodeURIComponent(id)}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setGuests((g) => ({ ...g, [id]: res?.ok && data ? data : "error" }))
  }

  // Server-side sofreh search (debounced). Empty query + "all" filter shows the
  // initial recent list as before; anything else searches all sofrehs.
  useEffect(() => {
    searchAbort.current?.abort()
    setSearching(false)
    setFailed(false)
    const qq = query.trim()
    if (qq === "" && filter === "all" && !showDeleted) {
      setResults(null)
      setSearchTotal(0)
      return
    }
    const key = `${qq}\x00${filter}\x00${showDeleted ? 1 : 0}\x000`
    const hit = cachedSearch(key)
    if (hit) {
      setResults(hit.rows)
      setSearchTotal(hit.total)
      setSearching(false)
      return
    }
    let cancelled = false
    setSearching(true)
    void (async () => {
      const ctl = new AbortController()
      searchAbort.current = ctl
      const res = await fetch(`/api/admin/search?q=${encodeURIComponent(qq)}&filter=${filter}&deleted=${showDeleted ? 1 : 0}&limit=30&offset=0`, { signal: ctl.signal }).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (cancelled) return
      setSearching(false)
      if (!res?.ok || !data) return setFailed(true)
      if (searchCache.current.size >= 50) searchCache.current.clear()
      searchCache.current.set(key, { at: Date.now(), total: data.total, rows: data.rows })
      setResults(data.rows)
      setSearchTotal(data.total)
    })()
    return () => {
      cancelled = true
      searchAbort.current?.abort()
    }
  }, [query, filter, showDeleted])

  async function loadMoreSofrehs() {
    setFailed(false)
    const shown = results ?? recent
    const key = `${query.trim()}\x00${filter}\x00${showDeleted ? 1 : 0}\x00${shown.length}`
    const hit = cachedSearch(key)
    if (hit) {
      setResults([...shown, ...hit.rows])
      setSearchTotal(hit.total)
      return
    }
    setSearching(true)
    searchAbort.current?.abort()
    const ctl = new AbortController()
    searchAbort.current = ctl
    const res = await fetch(`/api/admin/search?q=${encodeURIComponent(query.trim())}&filter=${filter}&deleted=${showDeleted ? 1 : 0}&limit=30&offset=${shown.length}`, { signal: ctl.signal }).catch(() => null)
    const data = await res?.json().catch(() => null)
    if (ctl.signal.aborted) return
    setSearching(false)
    if (!res?.ok || !data) return setFailed(true)
    if (searchCache.current.size >= 50) searchCache.current.clear()
    searchCache.current.set(key, { at: Date.now(), total: data.total, rows: data.rows })
    setResults([...shown, ...data.rows])
    setSearchTotal(data.total)
  }

  const shownSofrehs = results ?? recent
  const maxItems = Math.max(1, ...shownSofrehs.map((s) => s.items))
  const hasMore = results === null ? recent.length < totalSofrehs : shownSofrehs.length < searchTotal

  return (
    <div className="space-y-4">
      {failed && <p role="alert" className="text-sm text-destructive">جست‌وجو انجام نشد. نتایج قبلی نمایش داده می‌شوند.</p>}
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <SearchBox key={target} initial={initial} onQuery={setQuery} />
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
          <Button
            variant={showDeleted ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={showDeleted}
            onClick={() => setShowDeleted((v) => !v)}
            className={cn("gap-1.5 border", showDeleted ? "border-destructive/40 bg-destructive/10 font-bold text-destructive hover:bg-destructive/15 hover:text-destructive" : "text-muted-foreground")}
          >
            <Trash2 className="size-4" />
            نمایش حذف‌شده‌ها
          </Button>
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
          {isDesktop ? (
          <div>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>سفره</TableHead>
                  <TableHead>طرح</TableHead>
                  <TableHead>چیدنی‌ها</TableHead>
                  <TableHead>صفحه‌ها</TableHead>
                  <TableHead>ساخته‌شده</TableHead>
                  <TableHead>آخرین فعالیت</TableHead>
                  <TableHead className="w-24" aria-label="مهمون‌ها و مشاهده" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shownSofrehs.map((s) => (
                  <Fragment key={s.id}>
                  <TableRow>
                    <TableCell className="max-w-64">
                      <Link href={"/s/" + s.id} prefetch={false} className="flex min-w-0 items-center gap-2.5 font-medium hover:text-gold">
                        <span className="grid size-9 shrink-0 place-items-center rounded-full border border-gold/25 bg-gold/10 text-sm font-extrabold text-gold">
                          {[...s.name.trim()][0] ?? "؟"}
                        </span>
                        <span className="truncate">سفره‌ی {s.name}</span>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline" className={DESIGN_TINT[s.design]}>
                          {designName(s.design)}
                        </Badge>
                        {s.hideNames && <HiddenNamesBadge />}
                        {s.deleted && <DeletedBadge />}
                      </span>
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
                      <span className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-expanded={openId === s.id}
                          onClick={() => toggleGuests(s.id)}
                          className={cn("gap-1 text-muted-foreground", openId === s.id && "bg-gold/15 font-bold text-gold hover:bg-gold/20 hover:text-gold")}
                        >
                          <Users className="size-4" />
                          مهمون‌ها
                          <ChevronDown className={cn("size-3.5 transition-transform", openId === s.id && "rotate-180")} />
                        </Button>
                        <Link href={"/s/" + s.id} prefetch={false} aria-label={"مشاهده‌ی سفره‌ی " + s.name} className="p-1 text-muted-foreground transition-colors hover:text-gold">
                          <ChevronLeft className="size-4" />
                        </Link>
                      </span>
                    </TableCell>
                  </TableRow>
                  {openId === s.id && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={7} className="bg-muted/20 p-0">
                        <GuestList state={guests[s.id]} pages={s.pages} />
                      </TableCell>
                    </TableRow>
                  )}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>

          ) : (
          <ul className="divide-y">
            {shownSofrehs.map((s) => (
              <li key={s.id}>
                <div className="flex items-center gap-1 pe-2">
                  <Link href={"/s/" + s.id} prefetch={false} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 transition-colors active:bg-muted/50">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full border border-gold/25 bg-gold/10 font-extrabold text-gold">
                      {[...s.name.trim()][0] ?? "؟"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium">سفره‌ی {s.name}</span>
                        <Badge variant="outline" className={cn("shrink-0", DESIGN_TINT[s.design])}>
                          {designName(s.design)}
                        </Badge>
                        {s.hideNames && <HiddenNamesBadge />}
                        {s.deleted && <DeletedBadge />}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground" title={when(s.last)}>
                        {fa(s.items)} چیدنی
                        {s.pages > 1 && " · " + fa(s.pages) + " صفحه"} · {relativeTime(s.last)}
                      </span>
                    </span>
                    <ChevronLeft className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-expanded={openId === s.id}
                    aria-label={"مهمون‌های سفره‌ی " + s.name}
                    onClick={() => toggleGuests(s.id)}
                    className={cn("shrink-0 gap-1 text-muted-foreground", openId === s.id && "bg-gold/15 font-bold text-gold hover:bg-gold/20 hover:text-gold")}
                  >
                    <Users className="size-4" />
                    مهمون‌ها
                  </Button>
                </div>
                {openId === s.id && (
                  <div className="border-t bg-muted/20">
                    <GuestList state={guests[s.id]} pages={s.pages} />
                  </div>
                )}
              </li>
            ))}
          </ul>
          )}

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

// Owner soft-deleted this sofreh; it is restorable for a day, then purged.
function DeletedBadge() {
  return (
    <Badge variant="outline" className="shrink-0 border-destructive/40 bg-destructive/10 text-destructive" title="صاحب سفره حذفش کرده؛ تا یک روز قابل برگردوندنه">
      <Trash2 className="size-3" />
      حذف‌شده
    </Badge>
  )
}

// Owner hid guest names on the guest page; admin still sees them below.
function HiddenNamesBadge() {
  return (
    <Badge variant="outline" className="shrink-0 border-border bg-muted text-muted-foreground" title="صاحب سفره اسم مهمون‌ها رو از بقیه پنهان کرده">
      <EyeOff className="size-3" />
      اسم‌ها پنهان
    </Badge>
  )
}

function GuestList({ state, pages }: { state: GuestsState | undefined; pages: number }) {
  if (!state || state === "loading") return <p className="px-4 py-3 text-sm text-muted-foreground">در حال آوردن مهمون‌ها…</p>
  if (state === "error") return <p className="px-4 py-3 text-sm text-destructive">مهمون‌ها نیومدن؛ دوباره روی «مهمون‌ها» بزن.</p>
  if (state.rows.length === 0) return <p className="px-4 py-3 text-sm text-muted-foreground">هنوز کسی روی این سفره چیزی نذاشته.</p>
  return (
    <div className="px-2 py-2">
      <ul className="max-h-80 divide-y divide-border/50 overflow-y-auto">
        {state.rows.map((g) => (
          <li key={g.id} className="flex items-center gap-3 rounded-lg px-2 py-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-full border border-gold/25 bg-gold/10 text-xs font-extrabold text-gold">
              {[...g.guest.trim()][0] ?? "؟"}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{g.guest}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {ITEMS[g.kind] ?? g.kind}
                {pages > 1 && " · صفحه‌ی " + fa(g.page + 1)}
                {g.reported && " · گزارش‌شده"}
              </span>
            </span>
            {g.voice && <Mic className="size-4 shrink-0 text-muted-foreground" aria-label="پیام صوتی داره" />}
            {g.file && <Paperclip className="size-4 shrink-0 text-muted-foreground" aria-label="فایل ضمیمه داره" />}
            <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground" title={when(g.created_at)}>
              {relativeTime(g.created_at)}
            </span>
          </li>
        ))}
      </ul>
      {state.total > state.rows.length && (
        <p className="px-2 pt-2 text-xs text-muted-foreground">
          {fa(state.rows.length)} از {fa(state.total)} چیدنی نشون داده می‌شه.
        </p>
      )}
    </div>
  )
}
