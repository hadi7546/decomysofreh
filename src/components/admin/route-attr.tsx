"use client"

import { useEffect } from "react"

// Marks <html> while an admin page is mounted so globals.css can make the
// route crossfade near-instant there: admin navigation should feel like a
// tool, not a page turn. Removed on unmount (leaving the admin).
export function AdminRouteAttr() {
  useEffect(() => {
    document.documentElement.dataset.admin = "1"
    return () => {
      delete document.documentElement.dataset.admin
    }
  }, [])
  return null
}
