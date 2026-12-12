import { memo } from "react"

import { Carpet } from "@/components/art/carpets"
import { ItemArt } from "@/components/art/items"
import { CopyButton } from "@/components/ui/copy-button"
import type { PublicItem, Sofreh } from "@/lib/catalog"
import { cn } from "@/lib/utils"

export const fa = (n: number) => n.toLocaleString("fa-IR")

export function Board({
  design,
  imageSrc,
  className,
  children,
  ...props
}: { design: Sofreh["design"]; imageSrc?: string | null } & React.ComponentProps<"div">) {
  return (
    <div className={cn("relative aspect-[3/4] w-full select-none", className)} {...props}>
      <div className="absolute inset-0 overflow-hidden rounded-[3px] shadow-[0_28px_50px_-18px_rgb(0_0_0/85%)]">
        {design === "upload" && imageSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageSrc} alt="" className="size-full object-cover" draggable={false} />
        ) : design !== "upload" ? (
          <Carpet design={design} className="block size-full" />
        ) : null}
      </div>
      {children}
    </div>
  )
}

export const imageSrc = (s: Sofreh) => (s.image ? "/api/sofreh/" + s.id + "/image" : null)

// Memoized: a full board is 35 of these, and parent state changes (drawer
// open, form typing) should not re-render every gift on the board.
export const Placed = memo(function Placed({
  item,
  label,
  className,
  ...props
}: { item: Pick<PublicItem, "kind" | "x" | "y">; label?: string | null } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn("absolute w-[15%] -translate-x-1/2 -translate-y-1/2 outline-none", className)}
      style={{ left: item.x * 100 + "%", top: item.y * 100 + "%" }}
      {...props}
    >
      <ItemArt kind={item.kind} className="item-shadow block w-full" />
      {label && (
        <span className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-0.5 max-w-[88px] -translate-x-1/2 truncate rounded-full bg-background/90 px-1.5 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap text-foreground shadow">
          {label}
        </span>
      )}
    </button>
  )
})

export function LinkBox({ url, label }: { url: string; label: string }) {
  return (
    <div className="flex items-center gap-1 rounded-xl border bg-muted ps-3 pe-1 py-1">
      <span dir="ltr" className="w-0 flex-1 truncate text-right font-mono text-[13px] text-muted-foreground">
        {url.replace(/^https?:\/\//, "")}
      </span>
      <CopyButton text={url} label={label} variant="secondary" />
    </div>
  )
}
