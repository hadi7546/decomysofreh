import type { Metadata } from "next"
import Link from "next/link"
import { cookies } from "next/headers"

import { ItemArt } from "@/components/art/items"
import { ContactForm } from "@/components/contact"
import { CONTACT_COOKIE, isContactToken } from "@/lib/cookies"
import { hashToken, listSenderContacts } from "@/lib/db"

const TITLE = "درباره | سفره‌مو بچین"
const DESCRIPTION = "ساخته شده توسط هادی، برای سفره‌های یلدا و روزی شاید برای هفت‌سین نوروز."
const OG = { url: "/og.jpg", width: 1200, height: 630, alt: "سفره‌ی یلدای سفره‌مو بچین", type: "image/jpeg" }

const FAQS: { q: string; a: React.ReactNode }[] = [
  {
    q: "دو تا لینک دارم، کدوم مال چیه؟",
    a: (
      <>
        هر سفره دو تا لینک داره: «لینک سفره» برای دوستاته که روش چیزی بذارن و پیام بنویسن. «لینک صفحه‌ی خودت» (همونی که آخرش{" "}
        <span dir="ltr" className="font-mono text-[13px]">/owner</span> داره) برای خودته؛ با رمزی که موقع ساختن سفره گذاشتی واردش می‌شی و شب یلدا پیام‌ها رو می‌خونی.
      </>
    ),
  },
]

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

export default async function AboutPage() {
  const contactToken = (await cookies()).get(CONTACT_COOKIE)?.value
  const contactMessages = isContactToken(contactToken) ? listSenderContacts(hashToken(contactToken)) : []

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
        <a
          href="https://donofa.ir/decomysofreh"
          rel="noopener"
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-gold px-6 py-3 text-base font-bold text-background shadow transition hover:brightness-110"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-5">
            <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
          </svg>
          دونیت
        </a>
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
        <section className="mt-10" aria-labelledby="faq-title">
          <h2 id="faq-title" className="text-xl font-extrabold">سوالات متداول</h2>
          <div className="mt-4 space-y-3">
            {FAQS.map((f) => (
              <details key={f.q} className="group rounded-xl border border-foreground/10 bg-foreground/[0.03] px-4 py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[16px] font-bold [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </summary>
                <p className="mt-2 text-[15px] leading-7 text-foreground/90">{f.a}</p>
              </details>
            ))}
          </div>
        </section>
        <ContactForm messages={contactMessages} />
      </div>
    </main>
  )
}
