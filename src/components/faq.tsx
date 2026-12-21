"use client"

import Link from "next/link"
import { useState } from "react"

const FAQS: { q: string; a: React.ReactNode }[] = [
  {
    q: "دو تا لینک دارم، کدوم مال چیه؟",
    a: (
      <>
        هر سفره دو تا لینک داره: «لینک سفره» برای دوستاته که روش چیزی بذارن و پیام بنویسن. «لینک صفحه‌ی خودت» (همونی که آخرش{" "}
        <span dir="ltr" className="font-mono text-[13px]">/owner</span> داره) برای خودته؛ با رمزی که موقع ساختن سفره گذاشتی واردش می‌شی و شب یلدا پیام‌ها رو می‌خونی. اگه لینک صفحه‌ی خودت رو گم کردی، از{" "}
        <Link href="/login" className="font-bold text-gold underline decoration-gold/40 underline-offset-4 hover:decoration-gold">
          از صفحه‌ی ورود
        </Link>{" "}
        با نام کاربری یا لینک سفره و رمزت وارد شو.
      </>
    ),
  },
  {
    q: "نامه‌ها و پیام‌های صوتی چقدر امنن؟",
    a: "نامه‌ها و پیام‌های صوتی با رمزنگاری سرتاسری تو مرورگر مهمون قفل می‌شن و روی سرور فقط نسخه‌ی قفل‌شده‌شون می‌مونه. هیچ‌کس، حتی ما، نمی‌تونه بخونتشون یا گوششون بده؛ فقط صاحب سفره با رمز خودش، شب یلدا. خود رمزت هم هیچ‌وقت به سرور فرستاده نمی‌شه، پس اگه فراموشش کنی راهی برای برگردوندن پیام‌ها نیست.",
  },
  {
    q: "عکس سفره هم رمزنگاری می‌شه؟",
    a: "نه. عکس سفره همون تصویریه که مهمون‌ها روی سفره می‌بینن و روی سرور نگه داشته می‌شه؛ پس عکس خصوصی برای سفره‌ت نذار.",
  },
  {
    q: "اشتباهی دونیت کردم، چی کار کنم؟",
    a: "تیکت پشتیبانی فعلاً بسته است و فقط بخش ثبت خرید بازه؛ برای دونیت اشتباهی از اون بخش نمی‌شه درخواست ریفاند فرستاد.",
  },
]

export function Faq({ items = FAQS, standalone = false }: { items?: typeof FAQS; standalone?: boolean }) {
  const [open, setOpen] = useState<number | null>(standalone ? 0 : null)

  return (
    <section className={standalone ? undefined : "mt-10"} aria-labelledby="faq-title">
      {standalone ? (
        <h1 id="faq-title" className="text-2xl font-extrabold">سوالات متداول</h1>
      ) : (
        <h2 id="faq-title" className="text-xl font-extrabold">سوالات متداول</h2>
      )}
      <div className="mt-4 space-y-3">
        {items.map((f, i) => {
          const isOpen = open === i
          return (
            <div key={f.q} className="rounded-xl border border-foreground/10 bg-foreground/[0.03] px-4">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : i)}
                className="flex w-full cursor-pointer items-center justify-between gap-3 py-3 text-right text-[16px] font-bold"
              >
                {f.q}
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={`size-4 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out ${isOpen ? "rotate-180" : ""}`}
                  aria-hidden="true"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              <div
                className={`grid motion-safe:transition-[grid-template-rows] motion-safe:duration-300 motion-safe:ease-out ${isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
              >
                <div inert={!isOpen} className="overflow-hidden">
                  <p
                    className={`pb-3 text-[15px] leading-7 text-foreground/90 motion-safe:transition-opacity motion-safe:duration-300 ${isOpen ? "opacity-100" : "opacity-0"}`}
                  >
                    {f.a}
                  </p>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
