import { useId, useState } from "react"

export type Series = [number, number][]

const numbers = new Intl.NumberFormat("fa-IR")

export const tehranDate = new Intl.DateTimeFormat("fa-IR", {
  timeZone: "Asia/Tehran", month: "long", day: "numeric",
})
const tehranHour = new Intl.DateTimeFormat("fa-IR", {
  timeZone: "Asia/Tehran", hour: "2-digit", hourCycle: "h23",
})

export function GrowthChart({ data, hourly = false }: { data: Series; hourly?: boolean }) {
  const gradient = useId()
  const [index, setIndex] = useState(data.length - 1)
  if (!data.length) return null

  const min = Math.min(0, ...data.map(([, value]) => value))
  const max = Math.max(0, ...data.map(([, value]) => value))
  const firstDay = data[0][0]
  const span = data[data.length - 1][0] - firstDay
  const points = data.map(([day, value], i) => ({
    day: hourly ? tehranDate.format(day) : numbers.format(day),
    label: numbers.format(value) + (hourly ? " سفره" : ""),
    x: hourly && data.length > 1 ? i * 100 / (data.length - 1) : span ? ((day - firstDay) / span) * 100 : 50,
    y: (1 - (value - min) / (max - min || 1)) * 100,
  }))
  const line = points.map(({ x, y }) => `${x},${y}`).join(" ")
  const selected = points[index] ?? points[points.length - 1]
  const date = hourly ? selected.day + "، ساعت " + tehranHour.format(data[index][0]) : selected.day + " دسامبر"
  const tickCount = Math.min(points.length, hourly ? 4 : 7)
  const ticks = Array.from({ length: tickCount }, (_, i) =>
    Math.round(i * (points.length - 1) / Math.max(1, tickCount - 1))
  )
  const shortSpan = hourly && span < 3 * 86400000

  return (
    <figure className="my-5 rounded-2xl border border-border bg-card px-4 py-4 sm:px-6">
      <figcaption aria-live="polite" className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground">{date}</span>
        <strong className="text-lg text-gold">{selected.label}</strong>
      </figcaption>
      <div dir="ltr" className="relative mx-2 mt-6 mb-9 h-32 sm:h-40">
        <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full text-gold">
          <defs>
            <linearGradient id={gradient} x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".24" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".02" />
            </linearGradient>
          </defs>
          <path d="M0 0H100 M0 50H100 M0 100H100" stroke="currentColor" strokeOpacity=".16" vectorEffect="non-scaling-stroke" />
          <polygon points={`0,100 ${line} 100,100`} fill={`url(#${gradient})`} />
          <polyline points={line} stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" fill="none" />
        </svg>
        {ticks.map((i, tick) => (
          <span key={i} dir="rtl" style={{ left: `${points[i].x}%` }}
            className={`absolute top-full mt-3 whitespace-nowrap text-xs text-muted-foreground ${
              tickCount === 1 ? "-translate-x-1/2" : tick === 0 ? "" : tick === tickCount - 1 ? "-translate-x-full" : "-translate-x-1/2"
            }`}>
            {points[i].day}
            {shortSpan && <span className="block text-center">{tehranHour.format(data[i][0])}</span>}
          </span>
        ))}
        <span aria-hidden="true" style={{ left: `${selected.x}%`, top: `${selected.y}%` }}
          className="absolute size-3 -translate-1/2 rounded-full bg-gold ring-4 ring-gold/20" />
        <div
          role="slider"
          tabIndex={0}
          aria-label={hourly ? "رشد ساعتی سفره‌ها" : "نمودار رشد"}
          aria-valuemin={0}
          aria-valuemax={points.length - 1}
          aria-valuenow={index}
          aria-valuetext={date + "، " + selected.label}
          onKeyDown={(event) => {
            const last = points.length - 1
            const keys: Record<string, number> = {
              ArrowRight: index + 1, ArrowUp: index + 1, ArrowLeft: index - 1, ArrowDown: index - 1,
              Home: 0, End: last,
            }
            if (!(event.key in keys)) return
            event.preventDefault()
            setIndex(Math.max(0, Math.min(last, keys[event.key])))
          }}
          onPointerMove={selectPoint}
          onPointerDown={selectPoint}
          className="absolute inset-0 cursor-crosshair touch-pan-y focus-visible:outline-2 focus-visible:outline-gold"
        />
      </div>
    </figure>
  )

  function selectPoint(event: React.PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - left) / width * 100
    setIndex(points.reduce((best, point, i) =>
      Math.abs(point.x - x) < Math.abs(points[best].x - x) ? i : best, 0))
  }
}
