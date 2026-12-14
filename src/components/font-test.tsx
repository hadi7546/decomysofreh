"use client"

import { useEffect, useRef, useState } from "react"

import { SITE_FONTS, isSiteFontKey, type SiteFontKey } from "@/lib/site-fonts"

// Font test page: picking a font here only restyles this page. It never
// writes the site_font setting and never touches the localStorage entry
// the real site font uses, so the rest of the site stays as it was.
export function FontTest() {
  const [selected, setSelected] = useState<SiteFontKey>("vazirmatn")
  const [siteFont, setSiteFont] = useState<SiteFontKey | null>(null)
  const [size, setSize] = useState(17)
  const touched = useRef(false)

  useEffect(() => {
    fetch("/api/config", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!isSiteFontKey(d?.siteFont)) return
        setSiteFont(d.siteFont)
        if (!touched.current) setSelected(d.siteFont)
      })
      .catch(() => {})
  }, [])

  const font = SITE_FONTS.find((f) => f.key === selected) ?? SITE_FONTS[0]
  const pick = (key: SiteFontKey) => {
    touched.current = true
    setSelected(key)
  }

  return (
    <main className="mx-auto w-full max-w-4xl px-5 pt-8 pb-14">
      <h1 className="text-2xl font-extrabold">تست فونت</h1>
      <p className="mt-2 text-[15px] leading-8 text-muted-foreground">
        این صفحه فقط برای تسته؛ هر فونتی اینجا انتخاب کنی فقط همین صفحه عوض می‌شه و فونت کل سایت دست نمی‌خوره.
      </p>

      <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
        {SITE_FONTS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => pick(f.key)}
            aria-pressed={selected === f.key}
            className={`rounded-xl border p-3 text-right transition ${
              selected === f.key
                ? "border-gold bg-gold/10"
                : "border-foreground/12 bg-foreground/[0.03] hover:bg-foreground/[0.06]"
            }`}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold">{f.name}</span>
              {siteFont === f.key && (
                <span className="rounded-full bg-gold px-2 py-0.5 text-[11px] font-bold text-background">
                  فونت فعلی سایت
                </span>
              )}
            </span>
            <span className="mt-1.5 block text-lg leading-8" style={{ fontFamily: f.family }}>
              سفره‌مو بچین
            </span>
            <span className="mt-1 block text-xs leading-5 text-muted-foreground">{f.note}</span>
          </button>
        ))}
      </div>

      <label className="mt-6 flex items-center gap-3 text-sm font-bold">
        اندازه متن
        <input
          type="range"
          min={14}
          max={22}
          step={1}
          value={size}
          onChange={(e) => setSize(Number(e.target.value))}
          className="w-44 accent-[#e7b45a]"
        />
        <span className="text-muted-foreground">{size.toLocaleString("fa-IR")}</span>
      </label>

      <section
        data-testid="font-preview"
        className="mt-5 rounded-2xl border border-foreground/12 bg-card p-5 sm:p-8"
        style={{
          fontFamily: font.family,
          fontSize: `${size}px`,
          lineHeight: selected === "nastaliq" ? 2.2 : undefined,
        }}
      >
        <p className="text-[0.85em] font-bold text-gold">سفره‌مو بچین</p>
        <h2 className="mt-2 text-[2em] leading-[1.5] font-extrabold">سفرهٔ یلداتو بنداز، بقیه برات بچیننش</h2>
        <p className="mt-3 leading-[2] text-foreground/90">
          دوستات انار و هندونه و فال حافظ روی سفره‌ت می‌ذارن و برات نامه می‌نویسن. نامه‌ها و ویس‌ها تا شب یلدا
          مهر و موم می‌مونن و ساعت ۶ عصر ۳۰ آذر، فقط خودت با رمزت می‌تونی بازشون کنی.
        </p>

        <div className="mt-5 flex flex-wrap gap-3">
          <span className="inline-flex items-center rounded-xl bg-gold px-6 py-3 font-bold text-background">
            سفره بنداز
          </span>
          <span className="inline-flex items-center rounded-xl border border-foreground/15 px-6 py-3 font-bold">
            یه چیزی بذار روی سفره
          </span>
          <span className="inline-flex items-center rounded-xl bg-primary px-6 py-3 font-bold text-primary-foreground">
            دونیت
          </span>
        </div>

        <div className="mt-7 overflow-hidden rounded-2xl border-4 border-[#7a1f2b] bg-[#2a0f14] p-4">
          <div className="rounded-xl border border-dashed border-gold/50 p-4">
            <p className="text-center text-[1.15em] font-extrabold">سفرهٔ ساغی</p>
            <p className="mt-1 text-center text-[0.85em] text-muted-foreground">
              ۱۲ نفر تا حالا یه چیزی روی این سفره گذاشتن
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2.5 text-center sm:grid-cols-5">
              {[
                ["انار", "مریم"],
                ["هندونه", "علی"],
                ["فال حافظ", "سارا"],
                ["شمع", "سینا"],
                ["آجیل", "نگار"],
                ["چای", "مهرنوش"],
                ["شیرینی", "آناهیتا"],
                ["دیوان حافظ", "کیان"],
                ["گل", "ترانه"],
                ["کتاب", "بابک"],
              ].map(([item, guest]) => (
                <div key={item} className="rounded-lg bg-foreground/[0.05] px-2 py-3">
                  <p className="font-bold">{item}</p>
                  <p className="mt-0.5 text-[0.8em] text-muted-foreground">{guest}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-7 rounded-2xl border border-foreground/12 bg-foreground/[0.03] p-5">
          <p className="text-[0.85em] font-bold text-gold">نامهٔ مریم</p>
          <p className="mt-2 leading-[2]">
            یلدات مبارک! امسال هم کنار همیم، حتی اگه از دور. برات یه فال خوب گرفتم و یه انار دون‌شده گذاشتم
            روی سفره‌ت. شب یلدا که نامه‌ها باز شدن، اول اینو بخون.
          </p>
        </div>

        <p className="mt-6 leading-[2] text-muted-foreground">
          شمارش معکوس تا یلدا: ۷ روز و ۴ ساعت و ۱۲ دقیقه · ۱۲٬۳۴۵ سفره · ۵۶٬۷۸۹ چیدنی · اعداد: ۰۱۲۳۴۵۶۷۸۹
        </p>
        <p className="mt-2 leading-[2]">
          حروف: پ چ ژ گ ک ی · نیم‌فاصله: می‌خوام، نمی‌شه، سفره‌مو، خونهٔ مادربزرگ
        </p>
        <input
          readOnly
          value=""
          placeholder="اسمت رو بنویس، مثلاً مریم"
          className="mt-4 w-full rounded-xl border border-foreground/15 bg-background px-4 py-3 outline-none placeholder:text-muted-foreground"
        />
      </section>
    </main>
  )
}
