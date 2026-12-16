import type { MetadataRoute } from "next"

import { SITE_URL } from "@/lib/config"

export default function sitemap(): MetadataRoute.Sitemap {
  const base = SITE_URL.replace(/\/+$/, "")
  return [
    { url: base + "/", changeFrequency: "daily", priority: 1 },
    { url: base + "/about", changeFrequency: "monthly", priority: 0.6 },
  ]
}
