import { readFile } from "node:fs/promises"
import { join } from "node:path"

import sharp from "sharp"

import type { CarpetKey, Sofreh, ThemeVars } from "@/lib/catalog"
import { UPLOAD_DIR } from "@/lib/db"
import { getS3Object } from "@/lib/s3"

// Design-based theming for the guest and owner pages: the page container gets
// a set of CSS variable overrides derived from the sofreh's chosen carpet (or
// its uploaded photo), so gold accents, surfaces and the background tint
// follow the design. The red primary CTA deliberately stays brand-red, and
// home/about/admin/creation never see these variables.

// Each carpet's hue/saturation come from its own palette in
// src/components/art/carpets.tsx (border + field colors); the accent is that
// palette's light motif color, light enough for text on the dark background
// (all eight check out above 7:1 against their background and card colors).
const CARPET_THEMES: Record<CarpetKey, { hue: number; sat: number; accent: string }> = {
  // navy border (#1f2b4a/#2e3f66) over a madder field: periwinkle accent
  toranj: { hue: 222, sat: 0.45, accent: "#9db4e2" },
  // deep-red field (#74191f) with red flowers on navy: rose accent
  kashan: { hue: 352, sat: 0.42, accent: "#e88a90" },
  // rust field (#9a3f29) with an ivory border: ivory accent
  qashqai: { hue: 14, sat: 0.52, accent: "#ebdcbc" },
  // wine ground with gold boteh: the brand gold already is its accent
  termeh: { hue: 340, sat: 0.55, accent: "#e7b45a" },
  // ochre border (#c9893a) and navy motifs over rust: ochre accent
  gelim: { hue: 32, sat: 0.45, accent: "#e3aa54" },
  // near-black border over a madder field with a rust band: ember accent
  lori: { hue: 356, sat: 0.5, accent: "#eda06a" },
  // plain deep-red field inside a deep-red and cream border: warm ivory accent
  balochi: { hue: 350, sat: 0.5, accent: "#e7c47c" },
  // near-black ground, magenta and white flower border: pink accent
  golvani: { hue: 355, sat: 0.45, accent: "#e88a90" },
}

function hsl(h: number, s: number, l: number) {
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    const a = s * Math.min(l, 1 - l)
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return "#" + [f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, "0")).join("")
}

function alpha(hex: string, a: number) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return `rgb(${r} ${g} ${b} / ${a})`
}

// The full variable set for one hue/saturation/accent triple. Background and
// surfaces stay very dark (the app's calm look); only their tint moves.
function palette(hue: number, sat: number, accent: string): ThemeVars {
  const foreground = hsl(hue, 0.3, 0.93)
  return {
    "--background": hsl(hue, Math.min(sat, 0.45), 0.055),
    "--foreground": foreground,
    "--card": hsl(hue, Math.min(sat, 0.4), 0.085),
    "--card-foreground": foreground,
    "--popover": hsl(hue, Math.min(sat, 0.4), 0.1),
    "--popover-foreground": foreground,
    "--secondary": alpha(accent, 0.08),
    "--secondary-foreground": foreground,
    "--muted": alpha(accent, 0.06),
    "--muted-foreground": hsl(hue, 0.25, 0.76),
    "--accent": alpha(accent, 0.08),
    "--accent-foreground": foreground,
    "--border": alpha(accent, 0.14),
    "--input": alpha(accent, 0.18),
    "--ring": accent,
    "--gold": accent,
    "--theme-glow": alpha(accent, 0.13),
  }
}

// Uploaded photos: theme from the photo's dominant color, clamped so the
// page stays dark and readable whatever the photo looks like. Extraction is
// cached per image filename (uploads are immutable) so it costs one small
// sharp pass per photo per process; failures are not cached and fall back to
// the default theme. Local disk is tried before S3 here (unlike the image
// route): the bytes are identical when present, and it keeps S3 latency off
// the guest-page path for recent uploads.
const uploadCache = new Map<string, Promise<ThemeVars | null>>()

async function uploadTheme(image: string): Promise<ThemeVars | null> {
  if (!/^[a-f0-9]{32}\.webp$/.test(image)) return null
  const bytes =
    (await readFile(join(/*turbopackIgnore: true*/ UPLOAD_DIR, image)).catch(() => null)) ??
    (await getS3Object("uploads/" + image))
  if (!bytes) return null
  try {
    const { dominant } = await sharp(bytes, { limitInputPixels: 8_000_000 }).resize(64, 64, { fit: "inside" }).stats()
    const { r, g, b } = dominant
    const max = Math.max(r, g, b) / 255
    const min = Math.min(r, g, b) / 255
    const l = (max + min) / 2
    const d = max - min
    if (d === 0) return null
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    // a near-grayscale photo has no hue worth theming from
    if (s < 0.12) return null
    let h: number
    if (max === r / 255) h = ((g - b) / 255 / d) % 6
    else if (max === g / 255) h = (b - r) / 255 / d + 2
    else h = (r - g) / 255 / d + 4
    h = (h * 60 + 360) % 360
    const accent = hsl(h, Math.min(Math.max(s, 0.35), 0.65), 0.72)
    return palette(h, Math.min(s, 0.55), accent)
  } catch {
    return null
  }
}

export async function sofrehThemeStyle(sofreh: Sofreh): Promise<ThemeVars> {
  if (sofreh.design !== "upload") {
    const t = CARPET_THEMES[sofreh.design]
    return t ? palette(t.hue, t.sat, t.accent) : {}
  }
  if (!sofreh.image) return {}
  let pending = uploadCache.get(sofreh.image)
  if (!pending) {
    if (uploadCache.size >= 500) uploadCache.delete(uploadCache.keys().next().value!)
    pending = uploadTheme(sofreh.image)
    uploadCache.set(sofreh.image, pending)
    // do not cache a miss (transient S3/disk failure): retry next request
    pending.then((v) => {
      if (!v && uploadCache.get(sofreh.image!) === pending) uploadCache.delete(sofreh.image!)
    })
  }
  return (await pending) ?? {}
}
