import { useGuestLanguage } from "../guest-language"
import { CircleHelpIcon, LockIcon } from "lucide-react"
import { useState } from "react"
import { ItemArt } from "@/components/art/items"
import { ITEMS, type ItemConfigEntry, type ItemKind, type PaidPrices } from "@/lib/catalog"

export function SidePanel({ title, children, className }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={(className ? className + " " : "") + "rounded-2xl border bg-card p-5"}>
      {title && <h2 className="mb-4 text-xl font-bold">{title}</h2>}
      {children}
    </div>
  )
}

export function ItemGrid({ onPick, unlocked, allowPaid, paidFree, prices, itemConfig }: { onPick: (k: ItemKind) => void; unlocked?: Partial<Record<ItemKind, unknown>>; allowPaid?: boolean; paidFree?: boolean; prices: PaidPrices; itemConfig?: ItemConfigEntry[] }) {
  const { number: fa, t, en } = useGuestLanguage()
  const [paidHelpOpen, setPaidHelpOpen] = useState(false)
  // Admin config decides order, names and which items show at all;
  // without it (old cached shell) fall back to the built-in catalog.
  // Disabled items never reach the picker, paid or free; the admin
  // session (paidFree) still sees them so Hadi can test.
  const entries: ItemConfigEntry[] = itemConfig?.length
    ? [...itemConfig].sort((a, b) => a.order - b.order)
    : (Object.keys(ITEMS) as ItemKind[]).map((kind, order) => ({ kind, name: ITEMS[kind], enabled: true, order }))
  const visible = entries.filter((e) => e.enabled || paidFree)
  const nameOf = (k: ItemKind) => en ? t(ITEMS[k]) : entries.find((e) => e.kind === k)?.name ?? ITEMS[k]
  const artRevOf = (k: ItemKind) => entries.find((e) => e.kind === k)?.artRev
  // Paid gifts first (when they are allowed), cheapest first: the RTL
  // grid lays them out right to left, so the lowest price sits rightmost.
  const paid = visible.filter((e) => prices[e.kind]).map((e) => e.kind).sort((a, b) => (prices[a] ?? 0) - (prices[b] ?? 0))
  const shownPaid = !en && allowPaid ? paid : []
  const free = visible.filter((e) => !prices[e.kind]).map((e) => e.kind)
  const tile = (k: ItemKind) => (
    <button
      key={k}
      data-picker-item=""
      type="button"
      className="relative space-y-1 rounded-xl p-1.5 text-center outline-none transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => onPick(k)}
    >
      <ItemArt kind={k} artRev={artRevOf(k)} className="item-shadow mx-auto block w-14" />
      <span className="block text-xs leading-5 text-foreground/90">{nameOf(k)}</span>
      {prices[k] && (
        <span className="mx-auto flex w-fit items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-400">
          {!unlocked?.[k] && !paidFree && <LockIcon className="size-3" />}
          {paidFree ? "رایگان برای تو" : `${fa(prices[k] ?? 0)} تومان`}
        </span>
      )}
    </button>
  )
  return (
    <div className="space-y-4">
      {shownPaid.length > 0 && (
        <section>
          <div className="relative mb-2 flex items-center gap-1.5">
            <h3 className="text-xs font-bold text-amber-600 dark:text-amber-400">چیدنی‌های خاص</h3>
            <button
              type="button"
              aria-label="توضیح هزینه چیدنی‌های خاص"
              aria-expanded={paidHelpOpen}
              className="grid size-5 place-items-center rounded-full text-amber-600/80 outline-none transition hover:bg-amber-500/15 hover:text-amber-600 focus-visible:ring-2 focus-visible:ring-ring dark:text-amber-400/80 dark:hover:text-amber-400"
              onClick={() => setPaidHelpOpen((o) => !o)}
            >
              <CircleHelpIcon className="size-4" />
            </button>
            {paidHelpOpen && (
              <p role="tooltip" className="absolute start-0 top-full z-20 mt-1.5 w-64 max-w-[80vw] rounded-lg bg-foreground px-3 py-2 text-xs leading-5 text-background shadow-lg">
                هزینه‌ای که پرداخت می‌کنید برای صاحب سفره نیست، برای خود سایته.
              </p>
            )}
          </div>
          <div className="grid grid-cols-3 gap-x-2 gap-y-4">{shownPaid.map(tile)}</div>
        </section>
      )}
      <section>
        {shownPaid.length > 0 && <h3 className="mb-2 text-xs font-bold text-muted-foreground">{t("چیدنی‌های معمولی")}</h3>}
        <div className="grid grid-cols-3 gap-x-2 gap-y-4">{free.map(tile)}</div>
      </section>
    </div>
  )
}

// «ویرایش نامه‌ام»: the guest rewrites or appends to their own letter
// (and name), and deletes/replaces its voice note and picture, until
// unlock. Everything new is sealed in this browser to the owner
// public key, exactly like placement. Prefill comes from the copy
// kept on this device at placement; without it the guest appends a
// new chunk instead of replacing a letter they cannot read back.
