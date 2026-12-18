import { ITEMS, itemArtImage, type ItemKind } from "@/lib/catalog"

// The panel only needs image URLs. Keep the SVG renderers and inline
// artwork used for exports out of the admin page chunks.
export function ItemArt({ kind, artRev, className }: { kind: ItemKind; artRev?: string; className?: string }) {
  const src = itemArtImage(Object.hasOwn(ITEMS, kind) ? kind : "pomegranate", artRev)
  return <img src={src} alt="" draggable={false} loading="lazy" decoding="async" className={className} />
}
