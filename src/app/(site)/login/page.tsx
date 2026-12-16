import type { Metadata } from "next"

import { Logo } from "@/components/logo"
import { UsernameLogin } from "@/components/find-sofreh"

export const metadata: Metadata = {
  title: "ورود | سفره‌مو بچین",
  description: "با نام کاربری یا لینک سفره و رمزت وارد صفحه‌ی خودت شو.",
  robots: { index: false, follow: false },
}

export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-5 pt-5 pb-10">
      <header className="flex h-10 items-center">
        <a href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
          <Logo className="size-6" />
          سفره‌مو بچین
        </a>
      </header>
      <div className="flex flex-1 flex-col justify-center py-10">
        <h1 className="text-2xl font-extrabold">ورود به صفحه‌ی خودت</h1>
        <p className="mt-4 text-[17px] leading-9 text-foreground/90">
          با نام کاربری یا لینک سفره و رمزی که موقع ساختن سفره گذاشتی وارد شو؛ شب یلدا پیام‌ها رو همین‌جا می‌خونی.
        </p>
        <UsernameLogin />
      </div>
    </main>
  )
}
