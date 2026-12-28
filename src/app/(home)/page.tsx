import { Splash } from "./splash"
import { Landing } from "@/components/landing"
import { SITE_URL, UNLOCK_AT } from "@/lib/config"

const site = SITE_URL.replace(/\/+$/, "")
const jsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "سفره‌مو بچین",
  alternateName: ["سفره یلدا آنلاین", "سایت سفره شب یلدا", "سفره شب یلدا", "سفره یلدا", "سایت سفره یلدا", "سفره شب یلدایی"],
  keywords: "سفره یلدا آنلاین, فال حافظ, سفره شب یلدا, چیدن سفره یلدا, شب یلدا",
  url: site + "/",
  inLanguage: "fa-IR",
  description: "سایت سفره شب یلدا برای چیدن سفره شب یلدا. سفرهٔ یلداتو بنداز، بقیه برات بچیننش.",
}

// Static shell, regenerated at most every 30s. The capacity state is NOT
// baked in: Landing asks /api/status in the browser, so it flips as soon
// as the cap is reached or raised. unlockAt is baked at build time (the
// countdown itself ticks client-side).
export const revalidate = 30

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Splash />
      <Landing unlockAt={UNLOCK_AT} />
    </>
  )
}
