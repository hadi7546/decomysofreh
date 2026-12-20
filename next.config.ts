import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // Bound the on-demand guest shells, including old names after edits.
  cacheMaxMemorySize: 32 * 1024 * 1024,
  experimental: {
    isrFlushToDisk: false,
    // Client router cache: admin nav links prefetch fully, and a prefetched
    // (or just-visited) dynamic page is reused for 30s instead of paying a
    // fresh server render on every tap while the box is under traffic.
    // Data can be up to 30s old; the header refresh button forces fresh.
    staleTimes: { dynamic: 30 },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
        ],
      },
      { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" }] },
      { source: "/s/:id/owner", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ]
  },
  // The Go backend owns /api/*, the first-party Umami proxy (/stats/*),
  // the per-sofreh manifest and the OG image. In production nginx routes
  // those straight to Go and these rewrites never fire; they exist so a
  // single-origin local setup (next dev / next start alone) works too.
  // NOTE: rewrites are baked into the standalone build's routes manifest,
  // so BACKEND_URL here is read at BUILD time, unlike src/lib/backend.ts
  // which reads it per request — set both to the same backend. The
  // visitor's Cookie header is forwarded to our own backend (it derives
  // guest/contact/admin identity from it); the backend is responsible for
  // forwarding only an allowlist onward to the Umami origin.
  // beforeFiles so /stats/* cannot be swallowed by the [slug] admin route.
  // Nothing here matches "/" or a page route, so the ISR home shell and
  // the CSP proxy (which already excludes /api) are untouched.
  async rewrites() {
    const backend = (process.env.BACKEND_URL ?? "http://172.17.0.1:3748").replace(/\/+$/, "")
    return {
      beforeFiles: [
        { source: "/api/:path*", destination: backend + "/api/:path*" },
        { source: "/stats/:path*", destination: backend + "/stats/:path*" },
        { source: "/s/:id/manifest.webmanifest", destination: backend + "/s/:id/manifest.webmanifest" },
        { source: "/s/:id/opengraph-image", destination: backend + "/s/:id/opengraph-image" },
      ],
    }
  },
  async redirects() {
    return [
      { source: "/o/:id", destination: "/s/:id/owner", permanent: true },
      { source: "/find", destination: "/login", permanent: false },
    ]
  },
}

export default nextConfig
