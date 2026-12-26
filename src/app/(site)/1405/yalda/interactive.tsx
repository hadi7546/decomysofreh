"use client"

import { Fragment, useEffect, useState } from "react"
import { ArrowDown, ArrowUp, ChevronDown } from "lucide-react"
import { Logo } from "@/components/logo"
import { categories, events, series, stages } from "./content"

const fa = (value: number) => value.toLocaleString("fa-IR")
const links = [
  ["stack", "پشت صحنه"], ["growth", "رشد"], ["days", "خط زمانی"],
  ["night", "شب یلدا"], ["money", "پول و هزینه"], ["lessons", "درس‌ها"],
]

export function Navigation() {
  const [active, setActive] = useState("")
  const [showTop, setShowTop] = useState(false)

  useEffect(() => {
    const sections = links.map(([id]) => document.getElementById(id))
    function update() {
      const current = sections.filter(section => section && section.getBoundingClientRect().top <= 120).pop()
      setActive(current?.id ?? "")
      setShowTop(window.scrollY > 350)
    }
    update()
    window.addEventListener("scroll", update, { passive: true })
    window.addEventListener("resize", update)
    return () => {
      window.removeEventListener("scroll", update)
      window.removeEventListener("resize", update)
    }
  }, [])

  return (
    <>
      <nav aria-label="بخش‌های گزارش" className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur-lg">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-3 py-2 md:px-8">
          <a href="#start" className="hidden items-center gap-2 font-bold text-gold md:flex">
            <Logo className="size-8" /> سفره‌مو بچین
          </a>
          <div className="grid w-full grid-cols-3 text-center text-sm sm:flex sm:justify-center md:w-auto">
            {links.map(([id, label]) => (
              <a key={id} href={"#" + id} aria-current={active === id ? "location" : undefined}
                className="rounded-xl px-1 py-2 font-medium text-muted-foreground hover:text-foreground aria-[current=location]:bg-gold/10 aria-[current=location]:text-gold sm:px-3">
                {label}
              </a>
            ))}
          </div>
        </div>
      </nav>
      {showTop && (
        <a href="#start" aria-label="برگشت به بالا" className="fixed bottom-4 left-3 z-10 rounded-full border bg-card p-3 text-gold shadow-lg hover:border-gold">
          <ArrowUp size={18} />
        </a>
      )}
    </>
  )
}

function Choices({ labels, selected, select, name }: {
  labels: string[]
  selected: number
  select: (index: number) => void
  name: string
}) {
  return (
    <div role="group" aria-label={name} className="flex flex-wrap gap-2">
      {labels.map((label, i) => (
        <button key={label} aria-pressed={i === selected} onClick={() => select(i)}
          className="rounded-xl border bg-card px-3 py-2.5 text-sm font-semibold transition hover:border-gold/60 aria-pressed:border-gold aria-pressed:bg-gold aria-pressed:text-background sm:px-5">
          {label}
        </button>
      ))}
    </div>
  )
}

export function Architecture() {
  const [stage, setStage] = useState(0)
  const { nodes, note } = stages[stage]
  return (
    <>
      <Choices name="مرحله‌ی معماری" labels={stages.map(item => item.label)} selected={stage} select={setStage} />
      <div aria-live="polite" className="mt-4 rounded-3xl border bg-card p-5 sm:p-8">
        <div className="flex flex-col items-center justify-center gap-2 md:flex-row md:gap-4">
          {nodes.map(([name, description], index) => (
            <Fragment key={name}>
              {index > 0 && <ArrowDown aria-hidden className="shrink-0 text-[#C5A675] md:rotate-90" size={20} />}
              <div className="flex w-full max-w-60 flex-col justify-center rounded-2xl border border-[#C5A675]/30 bg-[#334B3C]/55 p-3 text-center md:min-h-32 md:flex-1">
                <bdi className="text-lg font-bold text-[#F2E9D9]">{name}</bdi>
                {stage === 2 && name === "Next.js" && (
                  <div aria-hidden className="my-1 flex justify-center gap-1">
                    {Array.from({ length: 5 }, (_, i) => <span key={i} className="h-3 w-2 rounded-xs bg-gold" />)}
                  </div>
                )}
                <bdi className="mt-1 text-sm text-muted-foreground">{description}</bdi>
              </div>
            </Fragment>
          ))}
        </div>
        {stage === 2 && <div className="mt-5 text-center text-sm text-gold">مرورگر مهمان ← <bdi>CDN · cdn.decomysofreh.ir</bdi></div>}
        <p className="mt-6 border-t pt-5 leading-8 text-foreground/90">{note}</p>
      </div>
    </>
  )
}

export function Growth() {
  const [mode, setMode] = useState(0)
  const [selected, setSelected] = useState<number>(series[0].length - 1)
  const points = series[mode]
  const ceiling = 90000
  const x = (i: number) => i * 100 / (points.length - 1)
  const y = (value: number) => 100 - value * 100 / ceiling
  const path = points.map(([, value], i) => {
    if (!i) return `M0 ${y(value)}`
    return mode ? `H${x(i)} V${y(value)}` : `L${x(i)} ${y(value)}`
  }).join(" ")
  const label = (day: number, value: number) =>
    `${fa(day)} دسامبر، ${mode ? "سقف " : ""}${day === 26 ? "حدود " : ""}${fa(value)} سفره`
  const [day, value] = points[selected]

  return (
    <>
      <Choices name="نوع نمودار" labels={["تعداد سفره‌ها", "سقف کل ظرفیت"]} selected={mode}
        select={index => {
          setMode(index)
          setSelected(series[index].length - 1)
        }} />
      <div className="mt-4 rounded-3xl border bg-card p-4 sm:p-8">
        <output className="block text-lg font-bold text-gold sm:text-2xl">{label(day, value)}</output>
        <div dir="ltr" role="group" aria-label="نمودار به ترتیب ثبت نقاط"
          className="relative mt-10 mr-3 mb-14 ml-12 h-52 text-xs text-muted-foreground sm:h-72 sm:text-sm">
          {[0, 30000, 60000, ceiling].map(tick => (
            <div key={tick} className="absolute w-full border-t border-dashed border-foreground/15" style={{ top: y(tick) + "%" }}>
              <span className="absolute right-full -translate-y-1/2 pr-2">{fa(tick)}</span>
            </div>
          ))}
          <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute size-full overflow-visible text-[#95c6a0]">
            <defs>
              <linearGradient id="area" x2="0" y2="1">
                <stop stopColor="currentColor" stopOpacity=".35" />
                <stop offset="1" stopColor="currentColor" stopOpacity=".02" />
              </linearGradient>
            </defs>
            <path fill="url(#area)" d={path + " V100 H0 Z"} />
            <path stroke="currentColor" strokeWidth="3" vectorEffect="non-scaling-stroke" fill="none" d={path} />
          </svg>
          {points.map(([date, count], i) => (
            <Fragment key={i}>
              <button aria-label={label(date, count)} aria-pressed={i === selected}
                onClick={() => setSelected(i)} onFocus={() => setSelected(i)} onMouseEnter={() => setSelected(i)}
                style={{ top: y(count) + "%", left: x(i) + "%", width: 100 / (points.length - 1) + "%" }}
                className="group absolute grid h-11 max-w-11 -translate-1/2 place-items-center rounded-full">
                <span className="size-3 rounded-full border-2 border-card bg-[#95c6a0] group-aria-pressed:size-4 group-aria-pressed:bg-gold group-aria-pressed:ring-4 group-aria-pressed:ring-gold/25" />
              </button>
              <span style={{ left: x(i) + "%" }} className="absolute top-full mt-4 -translate-x-1/2">{fa(date)}</span>
            </Fragment>
          ))}
        </div>
        <p className="border-t pt-4 text-sm leading-7 text-muted-foreground">با لمس هر نقطه یا بردن نشانگر روی آن، عددش نمایش داده می‌شود. فاصله‌ی نقطه‌ها ترتیب ثبت آن‌ها را نشان می‌دهد. همه‌ی تاریخ‌ها مربوط به دسامبرند.</p>
      </div>
    </>
  )
}

const categoryColors = [
  "", "text-amber-300", "text-rose-300", "text-emerald-300", "text-sky-300", "text-violet-300",
]

export function Timeline() {
  const [filter, setFilter] = useState(0)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const visible = events.filter(([, category]) => !filter || category === filter)
  const days = [...new Set(visible.map(([day]) => day))]
  const allOpen = open.size === visible.length

  function toggle(title: string) {
    setOpen(previous => {
      const next = new Set(previous)
      if (next.has(title)) next.delete(title)
      else next.add(title)
      return next
    })
  }

  return (
    <>
      <Choices name="دسته‌ی رویدادها" labels={categories} selected={filter} select={category => {
        setFilter(category)
        setOpen(new Set())
      }} />
      <div className="my-5 flex items-center justify-between">
        <span aria-live="polite" className="text-sm text-muted-foreground">{fa(visible.length)} رویداد</span>
        <button className="py-2 text-sm font-bold text-gold hover:underline"
          onClick={() => setOpen(new Set(allOpen ? [] : visible.map(([, , title]) => title)))}>
          {allOpen ? "بستن همه" : "باز کردن همه"}
        </button>
      </div>
      {days.map(day => (
        <div key={day} className="relative grid gap-3 border-r border-gold/30 pr-4 pb-8 last:pb-0 sm:grid-cols-[7rem_1fr] sm:pr-6">
          <h3 className="relative self-start font-bold text-gold sm:sticky sm:top-20 sm:mt-4 sm:text-lg">
            <span className="absolute top-1/2 -right-4 size-2.5 translate-x-1/2 -translate-y-1/2 rotate-45 bg-gold ring-4 ring-background sm:-right-6" />
            {fa(day)} دسامبر
          </h3>
          <div className="min-w-0 space-y-2">
            {visible.filter(([date]) => date === day).map(([, category, title, body]) => (
              <article key={title} className={`rounded-2xl border bg-card ${open.has(title) ? "border-gold/40" : "hover:border-gold/25"}`}>
                <button aria-expanded={open.has(title)} onClick={() => toggle(title)}
                  className="group grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 rounded-2xl p-4 text-right sm:grid-cols-[1fr_auto_auto] sm:px-6">
                  <span className="font-semibold leading-7">{title}</span>
                  <span className={`col-start-1 text-xs font-medium sm:col-start-2 sm:text-sm ${categoryColors[category]}`}>{categories[category]}</span>
                  <ChevronDown aria-hidden size={18} className="col-start-2 row-start-1 row-end-3 text-muted-foreground group-aria-expanded:rotate-180 motion-safe:transition-transform sm:col-start-3 sm:row-end-2" />
                </button>
                <p hidden={!open.has(title)} className="mx-4 border-t py-4 leading-8 text-foreground/85 sm:mx-6">{body}</p>
              </article>
            ))}
          </div>
        </div>
      ))}
    </>
  )
}
