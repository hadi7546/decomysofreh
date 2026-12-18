"use client"
import { useEffect, useRef, useState } from "react"
import { ArrowDown, ArrowUp, ChevronDown, ImageUp, RotateCcw } from "lucide-react"
import { Input } from "@/components/ui/input"
import { ItemArt } from "./item-art"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { fa } from "@/lib/format"
import type { ItemConfigEntry } from "@/lib/catalog"
import { SectionCard } from "@/components/admin/primitives"

// چیدنی‌ها, kept simple: one clean row per item (art, name, price if
// paid, on/off, edit). All the fiddly controls (rename, price, order,
// artwork) live inside the expanded edit panel, one item at a time.
// Everything saves to the backend settings and reaches the guest
// picker without a deploy; already-placed items keep their kind id.
export function ItemsPage() {
  const [items, setItems] = useState<ItemConfigEntry[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState("")
  const [filter, setFilter] = useState("all")
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState<string>("")
  const fileRef = useRef<HTMLInputElement>(null)
  const artKind = useRef<string>("")

  useEffect(() => {
    // Activity reconnects effects on return. Keep unsaved edits intact.
    if (items || failed) return
    const ctl = new AbortController()
    fetch("/api/admin/items", { signal: ctl.signal })
      .then(res => res.ok ? res.json() : null)
      .catch(() => null)
      .then(data => {
        if (ctl.signal.aborted) return
        if (Array.isArray(data?.items)) setItems(data.items)
        else setFailed(true)
      })
    return () => ctl.abort()
  }, [items, failed])

  function updateArt(kind: string, saved: ItemConfigEntry[]) {
    const artRev = saved.find(item => item.kind === kind)?.artRev
    patch(kind, { artRev })
  }

  const patch = (kind: string, p: Partial<ItemConfigEntry>) =>
    setItems((prev) => prev?.map((e) => (e.kind === kind ? { ...e, ...p } : e)) ?? prev)

  function move(kind: string, dir: -1 | 1) {
    setItems((prev) => {
      if (!prev) return prev
      const list = [...prev].sort((a, b) => a.order - b.order)
      const i = list.findIndex((e) => e.kind === kind)
      const j = i + dir
      if (i < 0 || j < 0 || j >= list.length) return prev
      ;[list[i], list[j]] = [list[j], list[i]]
      return list.map((e, order) => ({ ...e, order }))
    })
  }

  async function save() {
    if (!items) return
    setBusy(true); setMsg("")
    const res = await fetch("/api/admin/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: items.map((e) => ({ kind: e.kind, name: e.name, enabled: e.enabled, order: e.order, ...(e.paid ? { price: e.price } : {}) })) }),
    }).catch(() => null)
    const d = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !d?.ok) return setMsg(d?.error ?? "ذخیره نشد، دوباره امتحان کن.")
    setItems(d.items)
    setMsg("ذخیره شد.")
  }

  async function uploadArt(kind: string, file: File) {
    setBusy(true); setMsg("")
    const form = new FormData()
    form.append("art", file)
    const res = await fetch("/api/admin/items/" + kind + "/art", { method: "POST", body: form }).catch(() => null)
    const d = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !d?.ok) return setMsg(d?.error ?? "هنر آپلود نشد، دوباره امتحان کن.")
    updateArt(kind, d.items)
    setMsg("هنر تازه ذخیره شد.")
  }

  async function resetArt(kind: string) {
    setBusy(true); setMsg("")
    const res = await fetch("/api/admin/items/" + kind + "/art", { method: "DELETE" }).catch(() => null)
    const d = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !d?.ok) return setMsg(d?.error ?? "برنگشت، دوباره امتحان کن.")
    updateArt(kind, d.items)
    setMsg("هنر اصلی برگشت.")
  }

  const sorted = items ? [...items].sort((a, b) => a.order - b.order) : null
  const visible = sorted?.filter(item => {
    if (filter === "paid") return item.paid
    if (filter === "free") return !item.paid
    if (filter === "off") return !item.enabled
    return true
  })
  return (
    <SectionCard
      title="فهرست چیدنی‌ها"
      description="نام، قیمت، تصویر و ترتیب نمایش را ویرایش کنید."
      action={<Button size="sm" disabled={busy || !items} onClick={save}>{busy ? "دارم ذخیره می‌کنم…" : "ذخیره"}</Button>}
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/svg+xml,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ""
          if (f && artKind.current) uploadArt(artKind.current, f)
        }}
      />
      <div className="mb-2 flex flex-wrap gap-1 border-b pb-3">
        {[["all", "همه"], ["paid", "پولی"], ["free", "معمولی"], ["off", "خاموش"]].map(([key, label]) => (
          <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}
            className="rounded-lg px-3 py-2 text-xs text-muted-foreground hover:bg-muted aria-pressed:bg-accent aria-pressed:font-bold aria-pressed:text-gold">{label}</button>
        ))}
      </div>
      {failed ? <button className="text-sm text-destructive" onClick={() => setFailed(false)}>دریافت چیدنی‌ها انجام نشد. تلاش دوباره</button> : !sorted || !visible ? <Spinner /> : visible.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">موردی پیدا نشد.</p>
      ) : (
        <div className="divide-y">
          {visible.map(e => (
            <div key={e.kind} className={e.enabled ? "" : "opacity-55"}>
              <div className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:gap-3 sm:py-2.5">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="grid size-12 shrink-0 place-items-center rounded-xl border bg-muted/40">
                    <ItemArt kind={e.kind} artRev={e.artRev} className="w-9" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">{e.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {e.paid ? "پولی" : "معمولی"}
                      {e.artRev ? " · هنر سفارشی" : ""}
                      {!e.enabled ? " · خاموش" : ""}
                    </p>
                  </div>
                </div>
                {e.paid && (
                  <label className="flex w-full items-center gap-2 text-xs text-muted-foreground sm:w-auto sm:shrink-0">
                    <Input
                      dir="ltr"
                      inputMode="numeric"
                      aria-label={"قیمت " + e.name}
                      value={e.price ?? ""}
                      onChange={(ev) => patch(e.kind, { price: Number(ev.target.value.replace(/[^0-9۰-۹٠-٩]/g, "").replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0)).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))) || 0 })}
                      className="h-10 min-w-0 flex-1 bg-background text-left sm:h-9 sm:w-24 sm:flex-none"
                    />
                    تومان
                  </label>
                )}
                <div className="flex gap-2 sm:shrink-0">
                  <Button size="sm" className="h-10 flex-1 sm:h-8 sm:flex-none" variant={e.enabled ? "outline" : "default"} onClick={() => patch(e.kind, { enabled: !e.enabled })}>
                    {e.enabled ? "خاموش کن" : "روشن کن"}
                  </Button>
                  <Button size="sm" className="h-10 flex-1 sm:h-8 sm:flex-none" variant="ghost" aria-expanded={open === e.kind} onClick={() => setOpen(open === e.kind ? "" : e.kind)}>
                    ویرایش
                    <ChevronDown className={"size-4 transition-transform " + (open === e.kind ? "rotate-180" : "")} />
                  </Button>
                </div>
              </div>
              {open === e.kind && (
                <div className="mb-3 space-y-3 rounded-xl bg-muted/40 p-3">
                  <div className="flex flex-wrap gap-3">
                    <label className="min-w-44 flex-1 text-xs text-muted-foreground">
                      اسم
                      <Input
                        aria-label={"اسم " + e.kind}
                        value={e.name}
                        onChange={(ev) => patch(e.kind, { name: ev.target.value })}
                        className="mt-1 h-9 bg-background font-bold"
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-muted-foreground">ترتیب تو انتخاب‌گر:</span>
                    <Button size="icon-sm" variant="outline" aria-label="بالا" disabled={e === sorted[0]} onClick={() => move(e.kind, -1)}><ArrowUp className="size-4" /></Button>
                    <Button size="icon-sm" variant="outline" aria-label="پایین" disabled={e === sorted.at(-1)} onClick={() => move(e.kind, 1)}><ArrowDown className="size-4" /></Button>
                    <span className="mx-1 h-5 w-px bg-border" />
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => { artKind.current = e.kind; fileRef.current?.click() }}>
                      <ImageUp className="size-4" /> تعویض هنر
                    </Button>
                    {e.artRev && (
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => resetArt(e.kind)}>
                        <RotateCcw className="size-4" /> هنر اصلی
                      </Button>
                    )}
                    <Badge variant="outline" className="ms-auto font-mono" dir="ltr">{e.kind}</Badge>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
        <Button size="sm" disabled={busy || !items} onClick={save}>{busy ? "دارم ذخیره می‌کنم…" : "ذخیره"}</Button>
        {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
        {sorted && <span className="ms-auto text-xs text-muted-foreground">{fa(sorted.filter((e) => e.enabled).length)} از {fa(sorted.length)} روشنه</span>}
      </div>
    </SectionCard>
  )
}
