import type { Metadata, Viewport } from "next"
import { CSPProvider } from "@base-ui/react/csp-provider"
import localFont from "next/font/local"
import { headers } from "next/headers"
import { ViewTransition } from "react"

import { ToastProvider } from "@/components/ui/toast"
import { SITE_URL } from "@/lib/config"

import "./globals.css"

const vazir = localFont({ src: "./Vazirmatn.woff2", variable: "--font-vazir", weight: "100 900", display: "swap" })

const TITLE = "سفره‌مو بچین"
const DESCRIPTION = "سفرهٔ یلداتو بنداز، بقیه برات بچیننش. دوستات انار و هندونه و فال حافظ روش می‌ذارن و برات پیام می‌نویسن."
const OG_IMAGE = { url: "/og.jpg", width: 1200, height: 630, alt: "سفره‌ی یلدای سفره‌مو بچین", type: "image/jpeg" }

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { type: "website", url: "/", siteName: "سفره‌مو بچین", locale: "fa_IR", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE] },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: TITLE, statusBarStyle: "black-translucent" },
  icons: { apple: "/apple-touch-icon.png" },
}

export const viewport: Viewport = { themeColor: "#0d0a08", width: "device-width", initialScale: 1 }

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // per-request render: Next and Base UI need the CSP nonce from proxy.ts
  const nonce = (await headers()).get("x-nonce") ?? undefined
  const beacon = process.env.CF_BEACON_TOKEN
  return (
    <html lang="fa" dir="rtl" className={"dark " + vazir.variable}>
      <body className="min-h-dvh font-sans">
        <CSPProvider nonce={nonce}>
          <ToastProvider position="top-center">
            <ViewTransition default="page">{children}</ViewTransition>
          </ToastProvider>
        </CSPProvider>
        {beacon && (
          <script
            defer
            src="https://static.cloudflareinsights.com/beacon.min.js"
            nonce={nonce}
            data-cf-beacon={JSON.stringify({ token: beacon })}
          />
        )}
      </body>
    </html>
  )
}
