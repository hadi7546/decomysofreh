import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  experimental: {
    // Client router cache: admin nav links prefetch fully, and a prefetched
    // (or just-visited) dynamic page is reused for 30s instead of paying a
    // fresh server render on every tap while the box is under traffic.
    // Data can be up to 30s old; the header refresh button forces fresh.
    staleTimes: { dynamic: 30 },
  },
  // current satori (OG images) ships a yoga wasm; keep it external so the
  // standalone trace carries it as-is
  serverExternalPackages: ["satori"],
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
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
        ],
      },
      { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" }] },
      { source: "/s/:id/owner", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ]
  },
  async rewrites() {
    // Umami analytics first-party: tracker script + collect endpoint proxied
    // through our origin so adblockers and CSP stay happy. UMAMI_URL points at
    // the self-hosted Umami (public vhost works from inside the container).
    const umami = process.env.UMAMI_URL ?? "https://umami.okcomp.ir"
    return [
      { source: "/stats/script.js", destination: umami + "/script.js" },
      { source: "/stats/api/send", destination: umami + "/api/send" },
    ]
  },
  async redirects() {
    return [{ source: "/o/:id", destination: "/s/:id/owner", permanent: true }]
  },
}

export default nextConfig
