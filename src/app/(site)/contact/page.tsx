import type { Metadata } from "next"

import { HeaderBrand } from "@/components/header-brand"
import { ContactForm } from "@/components/contact"

export const metadata: Metadata = {
  title: "ثبت خرید | سفره‌مو بچین",
  description: "خرید چیدنی خاص رو ثبت کن تا بعد از بررسی، لینک چیدنش همین‌جا بیاد.",
  robots: { index: false, follow: false },
}

export default function ContactPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-5 pt-5 pb-10">
      <header className="flex h-10 items-center">
        <HeaderBrand />
      </header>
      <div className="flex flex-1 flex-col py-10">
        <ContactForm />
      </div>
    </main>
  )
}
