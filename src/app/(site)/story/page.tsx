import { ArrowDown, ArrowUp, ChartNoAxesColumn, Clock3 } from "lucide-react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getPrivateReport } from "./report"
import { GrowthChart } from "./growth"
import Image from "next/image"
import type { ReactNode } from "react"

import { Logo } from "@/components/logo"
import { fa } from "@/lib/format"

import candle from "../../../../backend/internal/app/assets/itemart-png/candle.png"
import divan from "../../../../backend/internal/app/assets/itemart-png/divan.png"
import pomegranate from "../../../../backend/internal/app/assets/itemart-png/pomegranate.png"
import { ChapterNav } from "./controls"
import styles from "./story.module.css"

export const dynamic = "force-dynamic"
export const metadata: Metadata = {
  title: "گزارش خصوصی یلدا",
  robots: { index: false, follow: false, nocache: true },
  alternates: null,
  openGraph: null,
  twitter: null,
}

const dateFormat = new Intl.DateTimeFormat("fa-IR", { day: "numeric", month: "long", timeZone: "Asia/Tehran" })
const timeFormat = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tehran" })

function Moment({ at, title, children }: { at: string; title: string; children: ReactNode }) {
  const date = new Date(`2026-12-${at}+03:30`)
  return (
    <article className={styles.moment}>
      <time dateTime={date.toISOString()}>
        {dateFormat.format(date)}
        <bdi dir="ltr">{timeFormat.format(date)}</bdi>
      </time>
      <div>
        <h3>{title}</h3>
        {children}
      </div>
    </article>
  )
}

export default async function StoryPage() {
  const report = await getPrivateReport()
  if (!report) notFound()
  const { midnight, dey3, hours } = report
  const favorites = [
    { name: "انار", image: pomegranate, count: dey3.pomegranates },
    { name: "شمع و شمعدون", image: candle, count: dey3.candles },
    { name: "دیوان حافظ", image: divan, count: dey3.books },
  ]

  return (
    <main id="top" className={styles.story}>
      <header className={styles.header}>
        <a href="/" className={styles.brand}><Logo className="size-8" />سفره‌مو بچین</a>
        <a className={styles.share} href="/1405/yalda">گزارش کامل مدیر</a>
      </header>

      <div className={styles.hero}>
        <div className={styles.cover}>
          <Image src="/yalda-story.webp" alt="" fill unoptimized preload />
        </div>
        <div className={styles.intro}>
          <div className={styles.kicker}>قصه‌ی سفره‌مو بچین <span /> ۱۸ آذر تا ۳ دی ۱۴۰۵</div>
          <h1>از یه لینک تا <strong>{fa(dey3.tables)} سفره</strong></h1>
          <p>یه لینک فرستادی و دوستات سفره‌ت رو چیدن. چی شد که تا آخر شب یلدا، روی سفره‌هاتون بیشتر از نیم میلیون چیدنی جا گرفت؟</p>
          <div className={styles.actions}>
            <a href="#start">شروع قصه <ArrowDown size={18} /></a>
            <a href="#numbers"><ChartNoAxesColumn size={18} /> نمودار رشد</a>
          </div>
        </div>
      </div>

      <ChapterNav />
      <div className={styles.timeline}>
        <section id="start">
          <div className={styles.heading}>
            <h2>اولین سفره</h2>
            <span><Clock3 size={14} /> ساعت‌ها به وقت تهران</span>
          </div>
          <Moment at="09T21:27" title="دوازده شب مونده به یلدا">
            <p>هادی اولین نسخه‌ی «سفره‌مو بچین» رو ساخت. کار تو این بود که یه طرح برای سفره‌ت انتخاب کنی و لینکش رو بفرستی. چیدن سفره با دوستات بود. می‌تونستی ببینی کی برات انار گذاشته، ولی برای خوندن نامه‌ش باید تا غروب یلدا صبر می‌کردی.</p>
          </Moment>
          <Moment at="09T22:23" title="یه کلمه به صفحه‌ی اول اضافه شد">
            <p>اول نوشته بودیم «سفرهٔ یلداتو بنداز، بقیه بچیننش». پنجاه‌وشش دقیقه بعد، یه «برات» اومد وسط جمله. حالا معلوم بود این همه انار و هندونه رو برای کی می‌چینن.</p>
            <blockquote>سفرهٔ یلداتو بنداز، بقیه <em>برات</em> بچیننش</blockquote>
          </Moment>
          <Moment at="11T20:40" title="از اینجا به بعد می‌شد صدات رو هم فرستاد">
            <p>کنار نامه یه دکمه‌ی ضبط گذاشتیم. حالا می‌شد یه دیوان حافظ روی سفره گذاشت، غزل رو با صدای خودت خوند و صبر کرد تا صاحب سفره شب یلدا صدا رو بشنوه.</p>
          </Moment>
        </section>

        <section id="sharing">
          <h2>لینک‌ها دست‌به‌دست شدن</h2>
          <Moment at="12T12:25" title="مهمونِ یه سفره، میزبانِ سفره‌ی بعدی">
            <p>فرض کن از لینک دوستت اومدی، براش یه شمع چیدی و نامه‌ت رو فرستادی. همون‌جا یه دکمه بود، «سفره خودتو بنداز». حالا نوبت تو بود که لینک بفرستی. اون ظهر راهی ساختیم که بفهمیم از هر سفره چند سفره‌ی دیگه پا گرفته.</p>
          </Moment>
          <Moment at="12T15:36" title="عکس سفره هم همراه لینک رفت">
            <p>دکمه‌ی اشتراک‌گذاری رو عوض کردیم. حالا می‌شد عکس سفره رو با همون چیزهایی که دوستات روش چیده بودن، همراه لینک براشون بفرستی.</p>
          </Moment>
          <Moment at="12T16:08" title="نیم ساعت بعد، نوبت استوری شد">
            <p>یه قاب عمودی هم برای استوری ساختیم. عکس روی گوشی خودت آماده می‌شد تا برای هر بار اشتراک‌گذاری، سرور از نو سفره رو نکشه.</p>
          </Moment>
        </section>

        <section id="rush">
          <h2>وقتی سایت شلوغ شد</h2>
          <Moment at="13T10:31" title="دو نفر، دو تا کار، یه صف">
            <p>وقتی یکی داشت نامه‌ش رو ثبت می‌کرد، ممکن بود یکی دیگه برای دیدن سفره‌ش معطل بمونه. صف دیدن سفره‌ها رو از صف ثبت نامه‌ها جدا کردیم.</p>
          </Moment>
          <Moment at="14T13:32" title="«ظرفیت این ساعت تکمیله»">
            <p>اگه این پیغام رو دیدی، دلیلش این بود که برای ساخت سفره‌ی تازه سقف گذاشته بودیم. هر بار تعداد سفره‌های ساخته‌شده توی ۶۰ دقیقه‌ی قبل رو می‌شمردیم. برای چیدن روی سفره‌های قبلی لازم نبود منتظر بمونی.</p>
          </Moment>
          <Moment at="16T18:23" title="لینک سفره‌ها اسم پیدا کرد">
            <p>حالا می‌تونستی به‌جای فرستادن یه آدرس پر از عدد و حرف، اسم کاربری‌ت رو با یه «@» ته آدرس سایت بذاری. این‌طوری حتی اگه لینک لابه‌لای پیام‌ها گم می‌شد، باز هم می‌شد پیدات کرد.</p>
          </Moment>
          <Moment at="18T21:06" title="خودِ شمردن مهمون‌ها هم دردسر شد">
            <p>هر بار که آمار رو نگاه می‌کردیم، سایت دوباره همه‌ی مهمون‌ها رو می‌شمرد و باز شدن سفره‌ها کند می‌شد. نتیجه‌ی شمارش رو یه مدت کوتاه نگه داشتیم تا همه‌ی گزارش‌ها از همون عدد استفاده کنن.</p>
          </Moment>
        </section>

        <section id="yalda">
          <h2>شب یلدا</h2>
          <Moment at="21T18:00" title="بالاخره وقت باز کردن نامه‌ها رسید">
            <p>تا همین یه دقیقه پیش، روی سفره فقط یه انار می‌دیدی و اسم کسی که اونو برات چیده بود. از ساعت شش، با رمزت می‌تونستی نامه‌ی پشت اون انار رو بخونی یا صدای دوستت رو بشنوی.</p>
          </Moment>
          <Moment at="22T00:00" title="نیمه‌شب، شش ساعت بعد از باز شدن نامه‌ها">
            <p>تا شروع اولین روز زمستون، {fa(midnight.visitors)} بازدیدکننده صفحه‌های سایت رو {fa(midnight.views)} بار دیده بودن. روی {fa(midnight.tables)} سفره، {fa(midnight.items)} چیدنی نشسته بود.</p>
          </Moment>
        </section>
        <section id="numbers">
          <h2>رشد سفره‌ها و بازدیدها</h2>
          <GrowthChart hours={hours} />
          <p>ساعت‌ها به وقت تهرانن. ثبت بازدیدها از ۲۱ آذر شروع شد و از اواخر شب یلدا تا صبح اول دی هم وقفه داشت. ستون‌های راه‌راه آمار روزهای ناقص رو نشون می‌دن و جاهای خالی یعنی آماری ثبت نشده. شمارش سفره‌ها از روی سوابق موجوده و ممکنه با گزارش‌های همون روز کمی فرق داشته باشه.</p>
        </section>
        <section className={styles.numbers}>
          <h2>یلدا به روایت عددها</h2>
          <p>از نیمه‌شب اول دی تا گزارش ۳ دی ۱۴۰۵، {fa(dey3.tables - midnight.tables)} سفره و {fa(dey3.items - midnight.items)} چیدنی دیگه هم اضافه شد.</p>
          <dl>
            <div><dt>سفره پهن کردین</dt><dd>{fa(dey3.tables)}</dd></div>
            <div><dt>چیدنی گذاشتین</dt><dd>{fa(dey3.items)}</dd></div>
          </dl>
          <h3>کدوم چیدنی بیشتر طرفدار داشت؟</h3>
          <ol className={styles.favorites}>
            {favorites.map(({ name, image, count }) => (
              <li key={name}>
                <Image src={image} alt="" width={54} height={54} unoptimized />
                {name}
                <strong>{fa(count)} بار</strong>
              </li>
            ))}
          </ol>
          <p>انار اول شد، ولی قصه‌ی جای دوم جالب‌تر بود. نیمه‌شب اول دی، شمع فقط یه دونه از دیوان حافظ جلو بود. تا سوم دی فاصله‌شون شد {fa(dey3.candles - dey3.books)} تا.</p>
          <p>اگه اون شب حتی یه شمع روی سفره‌ی کسی گذاشتی، تو هم یه تکه از این قصه‌ای. ممنون که سفره‌هامون رو چیدی.</p>
        </section>
        <footer className={styles.footer}>
          <a href="/">برگشت به سفره‌مو بچین</a>
          <a href="#top">بالای صفحه <ArrowUp size={16} /></a>
        </footer>
      </div>
    </main>
  )
}
