import type { Metadata } from "next"
import Link from "next/link"

import { ItemArt } from "@/components/art/items"
import { FindSofreh } from "@/components/find-sofreh"

export const metadata: Metadata = {
  title: "سفره‌مو پیدا کن | سفره‌مو بچین",
  description: "لینک سفره‌ت رو بچسبون تا لینک صفحه‌ی خودت رو بهت بدم.",
  robots: { index: false, follow: false },
}

export default function FindPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-5 pt-5 pb-10">
      <header className="flex h-10 items-center">
        <Link href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
          <ItemArt kind="pomegranate" className="size-6" />
          سفره‌مو بچین
        </Link>
      </header>
      <div className="flex flex-1 flex-col justify-center py-10">
        <h1 className="text-2xl font-extrabold">سفره‌مو پیدا کن</h1>
        <p className="mt-4 text-[17px] leading-9 text-foreground/90">
          لینک سفره‌ت رو بچسبون تا لینک صفحه‌ی خودت رو بهت بدم؛ با اون می‌تونی شب یلدا پیام‌ها رو بخونی.
        </p>
        <FindSofreh />
      </div>
    </main>
  )
}
