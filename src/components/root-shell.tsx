import type { Metadata, Viewport } from "next"
import { CSPProvider } from "@base-ui/react/csp-provider"
import localFont from "next/font/local"
import { ViewTransition } from "react"

import { ToastProvider } from "@/components/ui/toast"
import { NowruzMode } from "@/components/nowruz-mode"
import { RefCapture } from "@/components/ref-capture"
import { Umami } from "@/components/umami"
import { VersionCheck } from "@/components/version-check"
import { SITE_URL } from "@/lib/config"

const vazir = localFont({ src: "../app/Vazirmatn.woff2", variable: "--font-vazir", weight: "100 900", display: "swap" })
// English sofrehs only (html[lang="en"] in globals.css); preload off so the
// Persian home page never downloads them. Instrument Serif carries the
// headings, Google Sans Flex the body text.
const instrumentSerif = localFont({
  src: [
    { path: "../app/fonts/InstrumentSerif-400.woff2", weight: "400", style: "normal" },
    { path: "../app/fonts/InstrumentSerif-Italic.woff2", weight: "400", style: "italic" },
  ],
  variable: "--font-instrument-serif",
  display: "swap",
  preload: false,
})
const googleSansFlex = localFont({
  src: "../app/fonts/GoogleSansFlex.woff2",
  weight: "400 800",
  variable: "--font-google-sans-flex",
  display: "swap",
  preload: false,
})

const TITLE = "سفره‌مو بچین"
const DESCRIPTION = "سایت سفره شب یلدا. سفره شب یلدا را آنلاین بچین. سفرهٔ یلداتو بنداز، بقیه برات بچیننش. دوستات انار و هندونه و فال حافظ روش می‌ذارن و برات پیام می‌نویسن."
const OG_DESCRIPTION = "سفرهٔ یلداتو بنداز، بقیه برات بچیننش. دوستات انار و هندونه و فال حافظ روش می‌ذارن و برات پیام می‌نویسن."
const OG_IMAGE = { url: "/og.jpg?v=2", width: 1200, height: 630, alt: "سفره شب یلدا", type: "image/jpeg" }

export const rootMetadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "سفره یلدا آنلاین",
    "فال حافظ",
    "سایت سفره شب یلدا",
    "سفره شب یلدا",
    "سفره یلدا",
    "سایت سفره یلدا",
    "چیدن سفره شب یلدا",
    "سفره آنلاین شب یلدا",
    "سفره شب یلدایی",
    "چیدن سفره یلدا",
    "سفره یلدایی",
    "شب یلدا",
    "سفره‌مو بچین",
  ],
  robots: { index: true, follow: true },
  other: { "fontiran.com:license": "SLQVME9N" },
  alternates: { canonical: "/" },
  openGraph: { type: "website", url: "/", siteName: "سفره‌مو بچین", locale: "fa_IR", title: TITLE, description: OG_DESCRIPTION, images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", title: TITLE, description: OG_DESCRIPTION, images: [OG_IMAGE] },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "سفره‌مو بچین", statusBarStyle: "black-translucent" },
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
}

export const rootViewport: Viewport = { themeColor: "#0d0a08", width: "device-width", initialScale: 1 }

// Root layouts share this shell: (site) renders per request with the CSP
// nonce, (home) and (guest) are cached, so they get no nonce (see proxy.ts).
export function RootShell({ children, nonce, canvas }: Readonly<{ children: React.ReactNode; nonce?: string; canvas?: { background: string; colorScheme: "light" | "dark" } }>) {
  const umamiId = process.env.UMAMI_WEBSITE_ID ?? "5bcb4c6c-78c9-43e4-8dfe-b404916d836f"
  return (
    <html lang="fa" dir="rtl" className={"dark " + vazir.variable + " " + instrumentSerif.variable + " " + googleSansFlex.variable} style={canvas ? { backgroundColor: canvas.background, colorScheme: canvas.colorScheme } : undefined}>
      <body className="min-h-dvh font-sans" style={canvas ? { backgroundColor: canvas.background } : undefined}>
        <CSPProvider nonce={nonce}>
          <ToastProvider position="top-center">
            <ViewTransition default="page">{children}</ViewTransition>
          </ToastProvider>
        </CSPProvider>
        <RefCapture />
        <VersionCheck />
        <NowruzMode />
        <Umami websiteId={umamiId} />
      </body>
    </html>
  )
}
