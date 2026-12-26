"use client"

import { BookOpen, ChartNoAxesColumn, Moon, Send, TrendingUp } from "lucide-react"
import { useEffect, useState } from "react"

import styles from "./story.module.css"

const chapters = [
  { id: "start", name: "شروع", Icon: BookOpen },
  { id: "sharing", name: "دعوت‌ها", Icon: Send },
  { id: "rush", name: "شلوغی", Icon: TrendingUp },
  { id: "yalda", name: "شب یلدا", Icon: Moon },
  { id: "numbers", name: "آمار", Icon: ChartNoAxesColumn },
]

export function ChapterNav() {
  const [current, setCurrent] = useState("start")
  useEffect(() => {
    const sections = chapters.map(({ id }) => document.getElementById(id)!)
    function update() {
      const bottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
      const section = sections.findLast(el => el.getBoundingClientRect().top <= window.innerHeight * 0.35)
      setCurrent(bottom ? "numbers" : section?.id ?? "start")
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
    <nav aria-label="فصل‌های قصه" className={styles.nav}>
      {chapters.map(({ id, name, Icon }) => (
        <a key={id} href={`#${id}`} aria-current={current === id ? "location" : undefined}>
          <Icon size={17} />{name}
        </a>
      ))}
    </nav>
  )
}
