import type { MetadataRoute } from "next"

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "سفره‌مو بچین",
    short_name: "سفره‌مو بچین",
    description: "سفرهٔ یلداتو بنداز، بقیه برات بچیننش.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0d0a08",
    theme_color: "#0d0a08",
    lang: "fa",
    dir: "rtl",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  }
}
