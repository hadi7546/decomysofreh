"use client"

import { SproutIcon } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"

import { fa } from "@/lib/format"
import { HAFT_SIN_FROM, isNowruz, NOWRUZ_FROM, NOWRUZ_UNTIL, TAHVIL } from "@/lib/nowruz"

const units = ["روز", "ساعت", "دقیقه", "ثانیه"]

function Clock({ remaining, compact = false }: { remaining: number; compact?: boolean }) {
  const s = Math.ceil(remaining / 1000)
  const values = [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60]
  return (
    <div role="timer" className={compact ? "flex flex-wrap gap-x-3 text-xs" : "my-4 grid grid-cols-4 divide-x divide-border text-center"}>
      {values.map((value, i) => (
        <span key={units[i]} className="text-xs text-muted-foreground">
          <strong className={compact ? "inline-block min-w-5 text-center text-sm text-foreground" : "block text-3xl font-bold text-gold"}>
            {fa(value).padStart(2, "۰")}
          </strong>{" "}
          {units[i]}
        </span>
      ))}
    </div>
  )
}

export function NowruzTimer({ children }: { children: ReactNode }) {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const update = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const next = time < NOWRUZ_FROM ? NOWRUZ_FROM : time < TAHVIL ? time + 1000 - time % 1000 : NOWRUZ_UNTIL
      if (next > time) timer = setTimeout(update, Math.min(next - time, 2147483647))
    }
    update()
    document.addEventListener("visibilitychange", update)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", update)
    }
  }, [])

  if (now === null) return <h1 className="mt-6 text-[28px] font-extrabold md:mt-0 lg:text-5xl">سفره‌مو بچین</h1>
  if (!isNowruz(now)) return children
  return (
    <section className="mt-6 md:mt-0">
      <h1 className="text-[28px] leading-relaxed font-extrabold lg:text-5xl">
        {now >= TAHVIL ? "نوروز ۱۴۰۶ مبارک!" : "کم‌کم بهار می‌رسه"}
      </h1>
      {now < TAHVIL && (
        <div className="mt-4 max-w-md rounded-2xl border bg-linear-to-bl from-gold/10 to-card p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-bold">
            <SproutIcon className="size-5 text-[#bedb98]" />
            {now < HAFT_SIN_FROM ? "تا چیدن هفت‌سین" : "وقت چیدن هفت‌سینه!"}
          </h2>
          {now < HAFT_SIN_FROM && (
            <>
              <p className="mt-1 text-xs leading-6 text-muted-foreground">۲۰ اسفند</p>
              <Clock remaining={HAFT_SIN_FROM - now} />
            </>
          )}
          <div className="border-t pt-3">
            <h2 className="text-sm font-semibold">تا تحویل سال ۱۴۰۶</h2>
            <p className="mt-1 text-xs leading-6 text-muted-foreground">
              شنبه ۲۹ اسفند، ساعت <bdi dir="ltr">۲۳:۵۴:۴۳</bdi> به وقت ایران
            </p>
            <div className="mt-2"><Clock compact remaining={TAHVIL - now} /></div>
          </div>
        </div>
      )}
    </section>
  )
}
