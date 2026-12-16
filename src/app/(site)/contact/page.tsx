import type { Metadata } from "next"

import { Logo } from "@/components/logo"
import { ContactForm } from "@/components/contact"
import { getAboutPage } from "@/lib/backend"

export const metadata: Metadata = {
  title: "ارتباط | سفره‌مو بچین",
  description: "اگه حرفی، پیشنهادی یا مشکلی داری، یه تیکت باز کن و همین‌جا جوابش رو بگیر.",
  robots: { index: false, follow: false },
}

export default async function ContactPage() {
  // Same backend payload the about page used: the contact cookie resolves
  // to this sender's tickets, so the list renders with the page. If the
  // backend is unreachable the form still renders and loads client-side.
  const data = await getAboutPage().catch(() => null)

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-5 pt-5 pb-10">
      <header className="flex h-10 items-center">
        <a href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
          <Logo className="size-6" />
          سفره‌مو بچین
        </a>
      </header>
      <div className="flex flex-1 flex-col py-10">
        <ContactForm messages={data?.messages ?? []} />
      </div>
    </main>
  )
}
