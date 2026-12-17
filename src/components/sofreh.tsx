import { memo } from "react"

import { ItemArt } from "@/components/art/items"
import { HaftSinStrip } from "@/components/haft-sin"
import { CopyButton } from "@/components/ui/copy-button"
import { CDN_BASE, PAID_ITEMS, designImage, type PublicItem, type Sofreh } from "@/lib/catalog"
import { cn } from "@/lib/utils"

export { fa } from "@/lib/format"

// Full-viewport themed background for guest/owner pages: the page container
// is a centered column, so the tint and its soft top glow live on this fixed
// layer instead. Colors come from the theme variables set on the container
// (src/lib/theme.ts); without them it paints the default background.
export function ThemeBackdrop() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-10"
      style={{ background: "radial-gradient(120% 80% at 50% 0%, var(--theme-glow, transparent), transparent 55%), var(--background)" }}
    />
  )
}

export function Board({
  design,
  imageSrc,
  haftSin,
  className,
  children,
  ...props
}: { design: Sofreh["design"]; imageSrc?: string | null; haftSin?: boolean } & React.ComponentProps<"div">) {
  return (
    <div className={cn("relative aspect-[3/4] w-full select-none", className)} {...props}>
      <div className="absolute inset-0 overflow-hidden rounded-[3px] shadow-[0_28px_50px_-18px_rgb(0_0_0/85%)]">
        {design === "upload" && imageSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageSrc} alt="" className="size-full object-cover" draggable={false} />
        ) : design !== "upload" ? (
          // Pre-rendered on the server; inline SVG made phones draw the
          // whole carpet (and re-draw it on every parent render).
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={designImage(design, 1080)}
            srcSet={designImage(design, 540) + " 540w, " + designImage(design, 1080) + " 1080w"}
            sizes="(max-width: 768px) 100vw, 640px"
            alt=""
            className="block size-full"
            draggable={false}
          />
        ) : null}
      </div>
      {haftSin && <HaftSinStrip />}
      {children}
    </div>
  )
}

// ?v= carries the stored file name so a changed photo busts the day-long cache
export const imageSrc = (s: Sofreh) => (s.image ? CDN_BASE + "/api/sofreh/" + s.id + "/image?v=" + s.image.replace(/\.webp$/, "") : null)

// Memoized: a full board is 35 of these, and parent state changes (drawer
// open, form typing) should not re-render every gift on the board.
export const Placed = memo(function Placed({
  item,
  label,
  compact,
  artRev,
  className,
  ...props
}: { item: Pick<PublicItem, "kind" | "x" | "y" | "admin">; label?: string | null; compact?: boolean; artRev?: string } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn("absolute w-[15%] outline-none", className)}
      // Center the item with inset math instead of a translate: a
      // transformed button is its own stacking context, which trapped the
      // name's z-20 under later items. Without it the name paints above
      // every item on the board. Board is 3/4, so an item is 15% wide and
      // 11.25% of the height; half of each centers it.
      style={{ left: `calc(${item.x * 100}% - 7.5%)`, top: `calc(${item.y * 100}% - 5.625%)` }}
      {...props}
    >
      {(item.admin || PAID_ITEMS[item.kind]) && <span aria-hidden className="item-halo" />}
      <ItemArt kind={item.kind} artRev={artRev} className="item-shadow relative block w-full" />
      {label && (
        <span
          className={cn(
            "pointer-events-none absolute bottom-full left-1/2 z-20 -translate-x-1/2 truncate rounded-full bg-background/90 font-medium whitespace-nowrap text-foreground shadow",
            // Crowded boards (over 15 gifts) shrink the name and its gap.
            compact ? "mb-0 max-w-[64px] px-1 py-0 text-[9px] leading-3" : "mb-0.5 max-w-[88px] px-1.5 py-0.5 text-[11px] leading-4"
          )}
        >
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
