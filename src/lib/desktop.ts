"use client"

import { useSyncExternalStore } from "react"

const query = "(min-width: 1024px)"
const subscribe = (cb: () => void) => {
  const m = matchMedia(query)
  m.addEventListener("change", cb)
  return () => m.removeEventListener("change", cb)
}

export const useDesktop = () => useSyncExternalStore(subscribe, () => matchMedia(query).matches, () => false)
