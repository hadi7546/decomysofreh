"use client"

import { Check, Copy, Download } from "lucide-react"
import { useState } from "react"
import styles from "./brand.module.css"

const logos = [
  { id: "on-dark", label: "روی زمینهٔ تیره", bg: "#831725" },
  { id: "on-light", label: "روی زمینهٔ روشن", bg: "#F8EFDF" },
  { id: "mark", label: "نشان ساده", bg: "#451C1D" },
  { id: "mark-nowruz", label: "نشان عید", bg: "#0C1C1B" },
]

const palette = [
  ["اناری", "#A61E2A"], ["طلایی", "#F4D084"], ["کاهی", "#DDC6A4"],
  ["کاغذی", "#F8EFDF"], ["زرشکی تیره", "#451C1D"], ["شب یلدا", "#0D0A08"],
  ["سبز عید", "#247160"], ["جوانه", "#BEDB98"],
]

function Color({ name, hex }: { name: string; hex: string }) {
  const [status, setStatus] = useState("")
  async function copy() {
    try {
      await navigator.clipboard.writeText(hex)
      setStatus("کپی شد")
    } catch {
      setStatus("کپی نشد")
    }
    setTimeout(() => setStatus(""), 1700)
  }
  return (
    <button type="button" className={styles.color} onClick={copy} aria-label={`کپی کد رنگ ${name} ${hex}`}>
      <span className={styles.sample} style={{backgroundColor: hex}} />
      <span className="flex items-center justify-between gap-1">
        <span aria-live="polite">{status || name}</span>
        {status === "کپی شد" ? <Check size={15} /> : <Copy size={14} />}
      </span>
      <bdi>{hex}</bdi>
    </button>
  )
}

export function BrandGallery() {
  const [active, setActive] = useState(logos[0])
  return (
    <>
      <div className={styles.gallery}>
        <div className={styles.stage} style={{backgroundColor: active.bg}}>
          <img src={`/brand/${active.id}.svg`} alt={`سفره‌مو بچین، ${active.label}`} className={active.id.startsWith("mark") ? styles.mark : styles.logo} />
        </div>
        <div className={styles.tools}>
          <div className={styles.choices} role="group" aria-label="انتخاب نسخهٔ لوگو">
            {logos.map(logo => (
              <button key={logo.id} type="button" aria-pressed={logo === active} onClick={() => setActive(logo)}>
                {logo.label}
              </button>
            ))}
          </div>
          <div className={styles.files}>
            {["svg","png"].map(format => (
              <a key={format} href={`/brand/${active.id}.${format}`} download={`sofreh-${active.id}.${format}`} aria-label={`دانلود ${active.label} ${format}`}>
                <Download size={15} /> {format.toUpperCase()}
              </a>
            ))}
          </div>
        </div>
      </div>
      <section>
        <h2>رنگ‌های سفره</h2>
        <div className={styles.palette}>
          {palette.map(([name, hex]) => <Color key={hex} name={name} hex={hex} />)}
        </div>
      </section>
    </>
  )
}
