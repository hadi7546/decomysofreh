"use client"

import { useState } from "react"
import { Envelope } from "@/components/header-brand"
import { Wordmark } from "@/components/logo"
import styles from "./splash.module.css"

export function Splash() {
  const [dismissed, setDismissed] = useState(false)
  if (dismissed) return null

  return (
    <div
      aria-hidden
      className={styles.splash}
      onClick={() => setDismissed(true)}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget) setDismissed(true)
      }}
    >
      <div className={styles.icon}><Envelope index={0} intro /></div>
      <div className={styles.name}><Wordmark /></div>
    </div>
  )
}
