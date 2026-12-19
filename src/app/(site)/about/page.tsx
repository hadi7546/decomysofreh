import type { Metadata } from "next"
import Link from "next/link"

import { Logo } from "@/components/logo"
import { Faq } from "@/components/faq"
import { getAboutPage } from "@/lib/backend"

const TITLE = "درباره | سفره‌مو بچین"
const DESCRIPTION = "ساخته شده توسط هادی، برای سفره‌های یلدا و روزی شاید برای هفت‌سین نوروز."
const OG = { url: "/og.jpg?v=2", width: 1200, height: 630, alt: "سفره‌ی یلدای سفره‌مو بچین", type: "image/jpeg" }

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/about" },
  openGraph: { type: "website", url: "/about", siteName: "سفره‌مو بچین", locale: "fa_IR", title: TITLE, description: DESCRIPTION, images: [OG] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [OG] },
}

export default async function AboutPage() {
  // The backend resolves the contact cookie to this sender's messages and
  // reports the running build. If it is unreachable the page still renders
  // (FAQ, disclaimer, empty form) instead of 500ing; the version line then
  // falls back to the sha baked into this frontend build.
  const data = await getAboutPage().catch(() => null)
  const COMMIT_SHA = data?.commitSha || process.env.NEXT_PUBLIC_COMMIT_SHA || ""
  const isSha = /^[0-9a-f]{7,40}$/.test(COMMIT_SHA)
  const SHORT_SHA = COMMIT_SHA.slice(0, 7)

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-5 pt-5 pb-10">
      <header className="flex h-10 items-center">
        <a href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
          <Logo className="size-6" />
          سفره‌مو بچین
        </a>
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
        <div className="mt-4 flex w-full flex-col gap-3">
          <a
            href="https://daramet.com/decomysofreh"
            rel="noopener"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gold px-6 py-3 text-base font-bold text-background shadow transition hover:brightness-110"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-5">
              <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
            </svg>
            دونیت
          </a>
          <a
            href="https://t.me/decomysofreh"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-foreground/15 px-6 py-3 text-base font-bold transition hover:bg-foreground/[0.04]"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-5">
              <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/>
            </svg>
            تلگرام
          </a>
          <a
            href="https://www.instagram.com/decomysofreh"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-foreground/15 px-6 py-3 text-base font-bold transition hover:bg-foreground/[0.04]"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-5">
              <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
            </svg>
            اینستاگرام
          </a>
        </div>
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
        <section className="mt-10" aria-labelledby="contact-title">
          <h2 id="contact-title" className="text-xl font-extrabold">ارتباط</h2>
          <div className="mt-4 rounded-xl border border-foreground/10 bg-foreground/[0.03] p-4">
            <p className="text-[15px] leading-7 text-foreground/90">
              مشکلی پیش اومده یا سوالی داری؟ یه تیکت باز کن، همون‌جا جوابت رو می‌دیم و گفتگو ادامه پیدا می‌کنه.
            </p>
            <Link
              href="/contact"
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gold px-6 py-3 text-base font-bold text-background shadow transition hover:brightness-110"
            >
              ارتباط و تیکت‌ها
            </Link>
          </div>
        </section>
        <Faq />
        <nav className="mt-4 flex gap-5 text-sm font-bold text-gold">
          <Link href="/faq" className="hover:underline">همه‌ی سوالات متداول</Link>
          <Link href="/privacy" className="hover:underline">حریم خصوصی</Link>
        </nav>
        <section className="mt-10" aria-labelledby="disclaimer-title">
          <h2 id="disclaimer-title" className="text-xl font-extrabold">سلب مسئولیت</h2>
          <p className="mt-3 text-[15px] leading-7 text-foreground/90">
            مسئولیت تمامی تصاویر آپلودشده و نامه‌های نوشته‌شده به عهده‌ی خود کاربره و سایت هیچ مسئولیتی در قبالشون نداره.
          </p>
        </section>
      </div>
    </main>
  )
}
