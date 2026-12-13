"use client"

import { useDeferredValue, useMemo, useState } from "react"
import { ArrowDown, ArrowUp, Search } from "lucide-react"

import { fa } from "@/lib/format"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { ReferralNode } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useIsDesktop } from "@/components/admin/common"

const jalali = (t: number) =>
  new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Tehran" }).format(t)

// Arabic ي/ك and ZWNJ differences should not hide a name from search.
const norm = (s: string) => s.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/‌/g, " ").trim()

type Row = ReferralNode & {
  searchName: string
  searchReferrer: string
  referrerName: string | null
  direct: number
  descendants: number
  depth: number
}

type SortKey = "name" | "referrerName" | "gifts" | "direct" | "descendants" | "depth" | "createdAt"
type Filter = "all" | "referrer" | "referred"

const PAGE = 50

function buildRows(nodes: ReferralNode[]): Row[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const children = new Map<string, string[]>(nodes.map((n) => [n.id, []]))
  const parent = new Map<string, string>()
  for (const n of nodes) {
    if (n.referrerId && n.referrerId !== n.id && byId.has(n.referrerId)) {
      parent.set(n.id, n.referrerId)
      children.get(n.referrerId)!.push(n.id)
    }
  }
  const depth = new Map<string, number>()
  const descendants = new Map<string, number>()
  const seen = new Set<string>()
  const walk = (id: string, d: number) => {
    if (seen.has(id)) return
    seen.add(id)
    depth.set(id, d)
    let total = 0
    for (const c of children.get(id)!) {
      walk(c, d + 1)
      total += 1 + (descendants.get(c) ?? 0)
    }
    descendants.set(id, total)
  }
  for (const n of nodes) if (!parent.has(n.id)) walk(n.id, 0)
  // cycles (should not exist) still get rows instead of vanishing
  for (const n of nodes) if (!seen.has(n.id)) walk(n.id, 0)

  return nodes.map((n) => ({
    ...n,
    searchName: norm(n.name),
    searchReferrer: parent.has(n.id) ? norm(byId.get(parent.get(n.id)!)!.name) : "",
    referrerName: parent.has(n.id) ? byId.get(parent.get(n.id)!)!.name : null,
    direct: children.get(n.id)!.length,
    descendants: descendants.get(n.id) ?? 0,
    depth: depth.get(n.id) ?? 0,
  }))
}

export function ReferralList({ nodes }: { nodes: ReferralNode[] }) {
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const [sortKey, setSortKey] = useState<SortKey>("descendants")
  const [sortDir, setSortDir] = useState<1 | -1>(-1)
  const [shown, setShown] = useState(PAGE)

  const rows = useMemo(() => buildRows(nodes), [nodes])
  const isDesktop = useIsDesktop()
  // Typing stays responsive: filtering/sorting 1,700 rows runs on the
  // deferred value, not on every keystroke's render.
  const deferredQuery = useDeferredValue(query)

  const visible = useMemo(() => {
    const q = norm(deferredQuery)
    const filtered = rows.filter((r) => {
      if (filter === "referrer" && r.direct === 0) return false
      if (filter === "referred" && !r.referrerName) return false
      if (q && !r.searchName.includes(q) && !r.searchReferrer.includes(q)) return false
      return true
    })
    const val = (r: Row) => (sortKey === "referrerName" ? (r.referrerName ?? "") : r[sortKey])
    return filtered.sort((a, b) => {
      const va = val(a)
      const vb = val(b)
      const cmp = typeof va === "string" ? va.localeCompare(vb as string, "fa") : (va as number) - (vb as number)
      if (cmp !== 0) return cmp * sortDir
      // stable, useful tie-breaks whatever the column
      return b.descendants - a.descendants || b.direct - a.direct || b.gifts - a.gifts || b.createdAt - a.createdAt
    })
  }, [rows, deferredQuery, filter, sortKey, sortDir])

  const page = visible.slice(0, shown)

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) setSortDir((d) => (d === 1 ? -1 : 1))
    else {
      setSortKey(key)
      setSortDir(key === "name" || key === "referrerName" ? 1 : -1)
    }
    setShown(PAGE)
  }

  const head = (key: SortKey, label: string, className?: string) => (
    <TableHead key={key} className={className}>
      <button
        type="button"
        onClick={() => toggleSort(key)}
        aria-label={`مرتب‌سازی بر اساس ${label}`}
        className={cn("inline-flex items-center gap-1 transition-colors hover:text-foreground", sortKey === key && "font-bold text-gold")}
      >
        {label}
        {sortKey === key && (sortDir === -1 ? <ArrowDown className="size-3.5" /> : <ArrowUp className="size-3.5" />)}
      </button>
    </TableHead>
  )

  const sofrehLink = (id: string, name: string) => (
    <a href={`/s/${id}`} target="_blank" rel="noreferrer" className="font-bold hover:text-gold hover:underline">
      {name}
    </a>
  )

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:min-w-52 sm:max-w-xs">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setShown(PAGE)
            }}
            placeholder="جست‌وجوی اسم صاحب سفره یا مرجعش"
            className="ps-9"
          />
        </div>
        <div className="flex overflow-hidden rounded-xl border text-sm">
          {(
            [
              { key: "all", label: "همه" },
              { key: "referrer", label: "فقط مرجع‌دار" },
              { key: "referred", label: "فقط مرجع‌شده" },
            ] as { key: Filter; label: string }[]
          ).map((o) => (
            <button
              key={o.key}
              type="button"
              aria-pressed={filter === o.key}
              onClick={() => {
                setFilter(o.key)
                setShown(PAGE)
              }}
              className={cn("px-3 py-2 transition-colors", filter === o.key ? "bg-gold/15 font-bold text-gold" : "text-muted-foreground hover:bg-muted/60")}
            >
              {o.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground md:hidden">
          مرتب‌سازی
          <select
            value={sortKey}
            onChange={(e) => toggleSort(e.target.value as SortKey)}
            className="rounded-xl border bg-card px-2 py-2 text-foreground"
          >
            <option value="descendants">زیرمجموعه</option>
            <option value="direct">مرجع مستقیم</option>
            <option value="gifts">هدیه‌ها</option>
            <option value="depth">عمق زنجیره</option>
            <option value="createdAt">تاریخ ساخت</option>
            <option value="name">اسم</option>
          </select>
        </label>
        <p className="ms-auto text-xs text-muted-foreground tabular-nums">
          {fa(page.length)} از {fa(visible.length)} سفره
        </p>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-2xl border bg-card px-4 py-10 text-center text-sm text-muted-foreground">سفره‌ای با این جست‌وجو و فیلتر نیست.</p>
      ) : (
        <>
          {isDesktop ? (
          <div className="overflow-hidden rounded-2xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {head("name", "سفره")}
                  {head("referrerName", "مرجع")}
                  {head("gifts", "هدیه‌ها")}
                  {head("direct", "مرجع مستقیم")}
                  {head("descendants", "همهٔ زیرمجموعه")}
                  {head("depth", "عمق زنجیره")}
                  {head("createdAt", "ساخته‌شده")}
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="max-w-56 truncate">{sofrehLink(r.id, r.name)}</TableCell>
                    <TableCell className="max-w-56 truncate">
                      {r.referrerName && r.referrerId ? sofrehLink(r.referrerId, r.referrerName) : <span className="text-muted-foreground">مستقیم</span>}
                    </TableCell>
                    <TableCell className="tabular-nums">{fa(r.gifts)}</TableCell>
                    <TableCell className="tabular-nums">{fa(r.direct)}</TableCell>
                    <TableCell className="font-bold tabular-nums">{fa(r.descendants)}</TableCell>
                    <TableCell className="tabular-nums">{fa(r.depth + 1)}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{jalali(r.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          ) : (
          <div className="space-y-2">
            {page.map((r) => (
              <div key={r.id} className="rounded-2xl border bg-card px-4 py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate">{sofrehLink(r.id, r.name)}</p>
                  <p className="shrink-0 text-xs text-muted-foreground">{jalali(r.createdAt)}</p>
                </div>
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  مرجع: {r.referrerName && r.referrerId ? sofrehLink(r.referrerId, r.referrerName) : "مستقیم"}
                </p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
                  <span>هدیه {fa(r.gifts)}</span>
                  <span>مرجع مستقیم {fa(r.direct)}</span>
                  <span className="font-bold text-foreground">زیرمجموعه {fa(r.descendants)}</span>
                  <span>عمق {fa(r.depth + 1)}</span>
                </div>
              </div>
            ))}
          </div>

          )}
          {shown < visible.length && (
            <button
              type="button"
              onClick={() => setShown((s) => s + 100)}
              className="w-full rounded-2xl border bg-card py-3 text-sm font-bold transition-colors hover:bg-muted/60"
            >
              نمایش بیشتر ({fa(visible.length - shown)} سفرهٔ دیگه)
            </button>
          )}
        </>
      )}
      <p className="px-1 text-xs leading-5 text-muted-foreground">
        «مرجع‌دار» یعنی از سفره‌ش سفرهٔ تازه ساخته شده و «مرجع‌شده» یعنی خودش از سفرهٔ یکی دیگه اومده. عمق زنجیره از سفرهٔ اول زنجیره شمرده می‌شه.
      </p>
    </div>
  )
}
