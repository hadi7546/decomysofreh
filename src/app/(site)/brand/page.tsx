import { ArrowLeft, Download } from "lucide-react"
import { HeaderBrand } from "@/components/header-brand"
import { BrandGallery } from "./gallery"
import styles from "./brand.module.css"

export const metadata = {
  title: "هویت برند | سفره‌مو بچین",
  description: "نشان و لوگوی رسمی سفره‌مو بچین، رنگ‌ها و نقش‌های برگرفته از فرش ایرانی.",
  alternates: { canonical: "/brand" },
}

export default function BrandPage() {
  return (
    <main className={styles.page}>
      <header className="flex h-10 items-center justify-between">
        <HeaderBrand />
        <a href="/" className="flex items-center gap-2 text-sm text-muted-foreground">صفحهٔ اصلی <ArrowLeft size={17} /></a>
      </header>
      <div className={styles.intro}>
        <div>
          <h1>هویت برند</h1>
          <p>پاکت برای حرفی که می‌خوای به یه نفر بگی، مُهر برای اینکه فقط خودش بخونه.</p>
        </div>
        <a className={styles.download} href="/brand/sofreh-brand.zip" download>
          <Download size={18} /> دانلود بستهٔ لوگو <span>ZIP</span>
        </a>
      </div>
      <BrandGallery />
      <section>
        <h2>نقش‌های سفره</h2>
        <p>پاکت ساده، نشان اصلی ماست. توی سربرگ، با لمس پاکت یا حرکت موس روی سربرگ، یکی از این هفت نقش روی پاکت می‌شینه.</p>
        <div className={styles.patterns}>
          {Object.entries({termeh:"ترمه", gelim:"گلیم", kashan:"کاشان", qashqai:"قشقایی", balochi:"بلوچی", golvani:"گلونی", lori:"لری"}).map(([id, name]) =>
            <figure key={id}><img width="80" height="80" src={`/brand/${id}.svg`} alt="" /><figcaption>{name}</figcaption></figure>
          )}
        </div>
      </section>
      <footer>برای معرفی سفره‌مو بچین، از فایل اصلی با همین رنگ‌ها و تناسب‌ها استفاده کن. دور لوگو به اندازهٔ نصف پهنای پاکت فضای خالی بذار.</footer>
    </main>
  )
}
