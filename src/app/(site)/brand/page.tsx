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
      <section id="sasanian-cup" className={styles.cup}>
        <h2>از جام ساسانی تا مُهر پاکت</h2>
        <p>اگه به گل‌های روی نگین‌های جام دقت کنی، چهار گلبرگ رو می‌بینی که دور یک نقطه می‌چرخن. روی مُهر پاکت هم همین نقش رو با دو رنگ سرخ و طلایی می‌بینی.</p>
        <div className={styles.artworks}>
          <figure>
            <a href="/brand/sasanian-cup.jpg">
              <img src="/brand/sasanian-cup.jpg" width="500" height="500" loading="lazy"
                alt="جام ساسانی با نقش شاه در مرکز، سه ردیف نگین سرخ و شفاف و لوزی‌های سبز در شبکه‌ای از طلا" />
            </a>
            <figcaption>
              <h3>جام ساسانی</h3>
              <p>ایران، سدهٔ ششم میلادی</p>
              <a href="https://medaillesetantiques.bnf.fr/ws/catalogue/app/collection/record/ark%3A/12148/c33gbb62">کتابخانهٔ ملی فرانسه · <bdi>Camée.379</bdi></a>
            </figcaption>
          </figure>
          <figure>
            <a href="https://library.eranshahr.com/storage/app/uploads/public/6a9/2a0/751/6a92a0751e47a327089472.svg">
              <img src="/brand/sasanian-flower-horri.svg" width="1024" height="1024" loading="lazy"
                alt="طرح خطی گل ساسانی اثر Horri با چهار گلبرگ دور یک دایره" />
            </a>
            <figcaption>
              <h3>گل ساسانی <bdi lang="en">Sasanian Flower</bdi></h3>
              <p>اثر <bdi lang="en">Horri</bdi> · مجموعهٔ <bdi lang="en">Sassanian</bdi></p>
              <a href="https://library.eranshahr.com/?mode=cat_two&amp;value=Flower&amp;cat=Plant">کتابخانهٔ ایرانشهر</a>
              <span aria-hidden> · </span>
              <a href="https://library.eranshahr.com/sourceview?source=https://medaillesetantiques.bnf.fr/ws/catalogue/app/file/download/camee.379-a.jpg?key=3B8C94a3r5rhzZf3Cjw5Qg52bQqq5aiPg&amp;thumbw=500&amp;thumbh=600">منبع طرح</a>
            </figcaption>
          </figure>
        </div>
      </section>
      <section>
        <h2>نقش‌های سفره</h2>
        <p>پاکت ساده، نشان اصلی ماست. توی سربرگ، با لمس پاکت یا حرکت موس روی اسم یا لوگو، یکی از این هفت نقش روی پاکت می‌شینه.</p>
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
