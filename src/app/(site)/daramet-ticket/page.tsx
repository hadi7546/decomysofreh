import type { Metadata } from "next"

import { DarametTicketForm } from "@/components/daramet-ticket"
import { Logo } from "@/components/logo"

export const metadata: Metadata = {
  title: "پرداخت کردی؟ | سفره‌مو بچین",
  description: "پرداخت دارمت انجام شده؟ فقط ایمیلت رو بزن و تأیید کن.",
  robots: { index: false, follow: false },
}

export default function DarametTicketPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-5 pt-5 pb-10">
      <header className="flex h-10 items-center">
        <a href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
          <Logo className="size-6" />
          سفره‌مو بچین
        </a>
      </header>
      <div className="flex flex-1 flex-col py-10">
        <DarametTicketForm />
      </div>
    </main>
  )
}
