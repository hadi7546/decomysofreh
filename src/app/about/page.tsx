import type { Metadata } from "next"
import Link from "next/link"

import { ItemArt } from "@/components/art/items"
import { ContactForm } from "@/components/contact"

const TITLE = "درباره | سفره‌مو بچین"
const DESCRIPTION = "ساخته شده توسط هادی، برای سفره‌های یلدا و روزی شاید برای هفت‌سین نوروز."
const OG = { url: "/og.jpg", width: 1200, height: 630, alt: "سفره‌ی یلدای سفره‌مو بچین", type: "image/jpeg" }

// Baked at image build time from the CI build arg COMMIT_SHA. Empty in local dev.
const COMMIT_SHA = process.env.NEXT_PUBLIC_COMMIT_SHA ?? ""
const isSha = /^[0-9a-f]{7,40}$/.test(COMMIT_SHA)
const SHORT_SHA = COMMIT_SHA.slice(0, 7)

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/about" },
  openGraph: { type: "website", url: "/about", siteName: "سفره‌مو بچین", locale: "fa_IR", title: TITLE, description: DESCRIPTION, images: [OG] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [OG] },
}

export default function AboutPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-5 pt-5 pb-10">
      <header className="flex h-10 items-center">
        <Link href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
          <ItemArt kind="pomegranate" className="size-6" />
          سفره‌مو بچین
        </Link>
      </header>
      <div className="flex flex-1 flex-col justify-center py-10">
        <h1 className="text-2xl font-extrabold">درباره</h1>
        <p className="mt-4 text-[17px] leading-9 text-foreground/90">
          ساخته شده توسط{" "}
          <a href="https://hadi7546.ir" rel="noopener" className="font-bold text-gold underline decoration-gold/40 underline-offset-4 hover:decoration-gold">
            هادی
          </a>
          ، برای سفره‌های یلدا و روزی شاید برای هفت‌سین نوروز.
        </p>
        {isSha && (
          <p className="mt-6 text-sm leading-7 text-muted-foreground">
            نسخه‌ی در حال اجرا:{" "}
            <a href={`https://github.com/hadi7546/decomysofreh/commit/${COMMIT_SHA}`} rel="noopener" className="font-mono text-foreground underline decoration-foreground/40 underline-offset-4 hover:decoration-foreground">
              {SHORT_SHA}
            </a>{" "}
            ·{" "}
            <a href={`https://github.com/hadi7546/decomysofreh/releases/tag/build-${SHORT_SHA}`} rel="noopener" className="underline decoration-foreground/40 underline-offset-4 hover:text-foreground hover:decoration-foreground">
              مانیفست این نسخه
            </a>
          </p>
        )}
        <Link href="/" className="mt-8 self-start text-sm text-muted-foreground transition hover:text-foreground">
          برگشت به صفحه‌ی اصلی
        </Link>
        <ContactForm />
      </div>
    </main>
  )
}
