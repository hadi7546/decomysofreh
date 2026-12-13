"use client"

import { useEffect } from "react"

import { captureRefHost } from "@/lib/ref-host"

// Runs on every page so the external referrer is stored before any
// in-site navigation, whichever page the visitor lands on first.
export function RefCapture() {
  useEffect(() => {
    captureRefHost()
  }, [])
  return null
}
