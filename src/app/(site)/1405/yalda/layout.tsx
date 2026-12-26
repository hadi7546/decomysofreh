import type { Metadata } from "next"

const title = "یلدای ۱۴۰۵ | سفره‌مو بچین"
const description = "قصه‌ی «سفره‌مو بچین» از اولین کامیت تا هفت‌سین، از ۹ تا ۲۶ دسامبر ۲۰۲۶. هادی چطور سایت را ساخت، سفره‌ها چطور زیاد شدند و شب یلدا چه گذشت؟ نگاهی به درآمد، هزینه‌ها و درس‌های این تجربه."
const url = "/1405/yalda"
const images = [{ url: "/og.jpg?v=2", width: 1200, height: 630, alt: "سفره‌ی یلدای سفره‌مو بچین" }]

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: url },
  openGraph: { type: "article", url, siteName: "سفره‌مو بچین", locale: "fa_IR", title, description, images },
  twitter: { card: "summary_large_image", title, description, images },
}

export default function YaldaLayout({ children }: { children: React.ReactNode }) {
  return children
}
