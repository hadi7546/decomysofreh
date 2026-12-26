import { useId, useState } from "react"

export type Series = [number, number][]

const numbers = new Intl.NumberFormat("fa-IR")

export function GrowthChart({ data, unit = "" }: { data: Series; unit?: string }) {
  const gradient = useId()
  const [index, setIndex] = useState(data.length - 1)
  if (!data.length) return null

  const min = Math.min(0, ...data.map(([, value]) => value))
  const max = Math.max(0, ...data.map(([, value]) => value))
  const firstDay = data[0][0]
  const span = data[data.length - 1][0] - firstDay
  const points = data.map(([day, value]) => ({
    day: numbers.format(day),
    label: [numbers.format(value), unit].join(" ").trim(),
    x: span ? ((day - firstDay) / span) * 100 : 50,
    y: (1 - (value - min) / (max - min || 1)) * 100,
  }))
  const line = points.map(({ x, y }) => `${x},${y}`).join(" ")
  const selected = points[index] ?? points[points.length - 1]
  const tickStep = Math.ceil(points.length / 7)

  return (
    <figure className="my-5 rounded-2xl border border-border bg-card px-4 py-4 sm:px-6">
      <figcaption aria-live="polite" className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground">{selected.day} دسامبر</span>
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
        {points.map((point, i) => (
          <button
            key={i}
            type="button"
            aria-label={`${point.day} دسامبر، ${point.label}`}
            aria-pressed={selected === point}
            onPointerEnter={() => setIndex(i)}
            onFocus={() => setIndex(i)}
            onClick={() => setIndex(i)}
            style={{ left: `${point.x}%`, width: `${100 / Math.max(1, span)}%` }}
            className="group absolute -top-3 -bottom-10 max-w-11 -translate-x-1/2 cursor-pointer rounded-lg text-muted-foreground focus-visible:outline-2 focus-visible:outline-gold aria-pressed:text-gold"
          >
            <span className="absolute inset-x-0 top-3 bottom-10">
              <span
                style={{ top: `${point.y}%` }}
                className="absolute left-1/2 size-2 sm:size-3 -translate-1/2 rounded-full border-2 border-gold bg-card group-aria-pressed:bg-gold group-aria-pressed:ring-4 group-aria-pressed:ring-gold/20"
              />
            </span>
            {(i === points.length - 1 || (i % tickStep === 0 && points.length - 1 - i >= tickStep)) && (
              <span className="absolute inset-x-0 bottom-1 text-sm">{point.day}</span>
            )}
          </button>
        ))}
      </div>
    </figure>
  )
}
