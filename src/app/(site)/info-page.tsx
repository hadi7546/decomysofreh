import type { Metadata } from "next"

import { HeaderBrand } from "@/components/header-brand"

export function infoMetadata(path: string, heading: string, description: string): Metadata {
  const title = heading + " | سفره‌مو بچین"
  const images = [{ url: "/og.jpg?v=2", width: 1200, height: 630, alt: "سفره‌ی یلدای سفره‌مو بچین", type: "image/jpeg" }]
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", url: path, siteName: "سفره‌مو بچین", locale: "fa_IR", title, description, images },
    twitter: { card: "summary_large_image", title, description, images },
  }
}

export function InfoPage({ children }: { children: React.ReactNode }) {
  return (
    <main dir="rtl" className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-5 pt-5 pb-10">
      <header className="flex h-10 items-center">
        <HeaderBrand />
      </header>
      <div className="py-10">{children}</div>
    </main>
  )
}
