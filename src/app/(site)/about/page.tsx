import type { Metadata } from "next"
import Link from "next/link"

import { DonateGoal } from "@/components/donate-goal"
import { Logo } from "@/components/logo"
import { ContactForm } from "@/components/contact"
import { Faq } from "@/components/faq"
import { getAboutPage } from "@/lib/backend"

const TITLE = "درباره | سفره‌مو بچین"
const DESCRIPTION = "ساخته شده توسط هادی، برای سفره‌های یلدا و روزی شاید برای هفت‌سین نوروز."
const OG = { url: "/og.jpg", width: 1200, height: 630, alt: "سفره‌ی یلدای سفره‌مو بچین", type: "image/jpeg" }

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
  const contactMessages = data?.messages ?? []
  const COMMIT_SHA = data?.commitSha || process.env.NEXT_PUBLIC_COMMIT_SHA || ""
  const isSha = /^[0-9a-f]{7,40}$/.test(COMMIT_SHA)
  const SHORT_SHA = COMMIT_SHA.slice(0, 7)

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-5 pt-5 pb-10">
      <header className="flex h-10 items-center">
        <Link href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
          <Logo className="size-6" />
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
        </div>
        <DonateGoal className="mt-4" />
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
        <Faq />
        <section className="mt-10" aria-labelledby="disclaimer-title">
          <h2 id="disclaimer-title" className="text-xl font-extrabold">سلب مسئولیت</h2>
          <p className="mt-3 text-[15px] leading-7 text-foreground/90">
            مسئولیت تمامی تصاویر آپلودشده و نامه‌های نوشته‌شده به عهده‌ی خود کاربره و سایت هیچ مسئولیتی در قبالشون نداره.
          </p>
        </section>
        <ContactForm messages={contactMessages} />
      </div>
    </main>
  )
}
