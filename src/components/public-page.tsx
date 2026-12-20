"use client"

import { Logo } from "@/components/logo"
import { PublicSnapshot } from "@/components/public-snapshot"

export function PublicPage() {
  return (
    <main className="w-full">
      <header className="flex h-10 items-center justify-between px-5 pt-5">
        <a href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
          <Logo className="size-6" /> سفره‌مو بچین
        </a>
        <a href="/" className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-background">سفره بنداز</a>
      </header>

      <section className="pt-5">
        <PublicSnapshot />
      </section>
    </main>
  )
}
