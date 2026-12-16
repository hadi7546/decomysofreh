import type { Metadata } from "next"
import Link from "next/link"

import { GiftLink } from "@/components/gift-link"
import { Logo } from "@/components/logo"

export const metadata: Metadata = {
  title: "هدیهٔ یلدایی | سفره‌مو بچین",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

export default async function GiftPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-5 pt-5 pb-10">
      <header className="flex h-10 items-center">
        <Link href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
          <Logo className="size-6" />
          سفره‌مو بچین
        </Link>
      </header>
      <div className="flex flex-1 flex-col justify-center py-10">
        <GiftLink token={token} />
      </div>
    </main>
  )
}
