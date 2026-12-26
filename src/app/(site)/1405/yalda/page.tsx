import { ArrowDown, MoonStar } from "lucide-react"
import { Architecture, Growth, Navigation, Timeline } from "./interactive"
import { Sofreh } from "./sofreh"

const width = "mx-auto w-full max-w-6xl px-4 sm:px-8"
const section = "scroll-mt-28 py-12 sm:scroll-mt-20 sm:py-20"
const paragraph = "max-w-3xl text-base leading-8 text-foreground/90 sm:text-[17px] sm:leading-9"
const ledger = [
  "min-w-0 rounded-3xl border bg-card",
  "p-4 sm:p-7 [&_h3]:text-lg [&_h3]:font-bold",
  "[&_table]:my-5 [&_table]:w-full [&_table]:text-right [&_table]:text-sm",
  "sm:[&_table]:text-base [&_tr]:border-b [&_td]:py-3 [&_th]:pb-3",
  "[&_th]:text-muted-foreground [&_td:last-child]:text-gold [&_td:last-child]:font-bold [&_td:last-child]:whitespace-nowrap",
  "[&_p]:text-sm [&_p]:leading-7 [&_p]:text-muted-foreground",
].join(" ")

function Heading({ index, title }: { index: string, title: string }) {
  return (
    <div className="mb-6">
      <div className="mb-2 flex items-center gap-3 text-sm font-semibold text-gold before:h-px before:w-8 before:bg-[#C5A675]">{index}</div>
      <h2 className="text-2xl leading-relaxed font-extrabold text-balance sm:text-4xl">{title}</h2>
    </div>
  )
}

function Stats({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl
      border border-[#C5A675]/20 bg-[#C5A675]/20 text-center text-sm
      text-muted-foreground sm:grid-cols-5 [&>div]:bg-card [&>div]:px-1 [&>div]:py-5
      [&>div:last-child]:col-span-2 sm:[&>div:last-child]:col-span-1 [&_b]:mb-1 [&_b]:block [&_b]:text-xl
      [&_b]:font-extrabold [&_b]:text-[#F2E9D9] lg:[&_b]:text-3xl [&_small]:text-sm [&_small]:font-medium
      [&_small]:text-gold">
      {children}
    </div>
  )
}

export default function YaldaReport() {
  return (
    <div id="start" dir="rtl" className="min-h-dvh bg-background font-sans [overflow-wrap:anywhere] [&_button]:cursor-pointer [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-gold">
      <Navigation />
      <header className="bg-[radial-gradient(ellipse_at_18%_40%,#742D3555,transparent_55%)]">
        <div className={width}>
          <div className="grid items-center gap-7 py-10 md:grid-cols-2 md:py-16">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-gold">
                گزارش پروژه <span className="text-[#C5A675]/60">/</span> ۹ تا ۲۶ دسامبر ۲۰۲۶
              </div>
              <h1 className="my-5 text-4xl leading-tight font-extrabold text-[#F2E9D9] sm:text-5xl lg:text-6xl">
                سفره‌مو بچین
                <span className="mt-3 block text-2xl text-gold sm:text-3xl">یلدای ۱۴۰۵</span>
              </h1>
              <div className={paragraph + " space-y-3"}>
                <p>قصه‌ی «سفره‌مو بچین» از یک سفره و یک لینک شروع شد. در سایتی که هادی ساخته بود، هر کس می‌توانست سفره‌ای بچیند و با فرستادن لینکش، دوستانش را به شب یلدا دعوت کند. هر مهمان یک چیدنی روی سفره می‌گذاشت و کنارش نامه‌ای برای صاحب سفره می‌نوشت. فال حافظ هم بود.</p>
                <p>نامه‌ها رمزنگاری می‌شدند و تا شب یلدا قفل می‌ماندند. صاحب سفره باید تا آن شب صبر می‌کرد تا ببیند مهمان‌ها برایش چه نوشته‌اند.</p>
              </div>
              <a href="#days" className="mt-6 inline-flex items-center gap-3 rounded-xl bg-gold px-5 py-3 font-bold text-background transition hover:brightness-110">
                روایت روزبه‌روز <ArrowDown size={18} />
              </a>
            </div>
            <div className="mx-auto w-full max-w-sm md:max-w-none"><Sofreh /></div>
          </div>
          <Stats>
            <div><b>۵۷۱</b>کامیت</div>
            <div><b><small>حدود</small> ۸۴٬۸۰۰</b>سفره</div>
            <div><b>۱٫۳۸ <small>میلیون</small></b>بازدید</div>
            <div><b>۳٫۶۹ <small>میلیون</small></b>بازدید صفحه</div>
            <div><b>۵۳۰٬۱۹۶</b>چیدنی</div>
          </Stats>
        </div>
      </header>
      <main>
        <div className={width + " divide-y"}>
          <section id="stack" className={section}>
            <Heading index="۰۱ ‌ / ‌ معماری" title="پشت صحنه‌ی سایت چه گذشت؟" />
            <p className={paragraph + " mb-6"}>اول همه‌ی بخش‌های سایت کنار هم در یک کانتینر اجرا می‌شدند. بعد هادی گفت «بکند رو با گو بنویس» و «بکند رو از فرانت جدا نگه دار». این‌طور شد که بخش پردازش داده‌ها از بخشی که بازدیدکننده می‌دید جدا شد.</p>
            <Architecture />
          </section>
          <section id="growth" className={section}>
            <Heading index="۰۲ ‌ / ‌ مقیاس" title="سفره‌ها چطور زیاد شدند؟" />
            <Growth />
            <p className={paragraph + " mt-6"}>تا ۲۰ دسامبر، در حدود ۹۰٪ بازدیدها معلوم نبود بازدیدکننده از کدام سایت آمده، اما ۹۷٪ ورودها از راه لینک سفره‌ها بود. مهمان‌ها لینک‌ها را در سروش، تلگرام و ایتا دست‌به‌دست می‌کردند.</p>
          </section>
          <section id="days" className={section}>
            <Heading index="۰۳ ‌ / ‌ دفتر پروژه" title="روزبه‌روز با سفره‌مو بچین" />
            <Timeline />
          </section>
        </div>

        <section id="night" className={section + " border-y border-[#C5A675]/40 bg-linear-to-bl from-[#742D35] via-[#461a21] to-[#211215] text-[#F2E9D9]"}>
          <div className={width}>
            <MoonStar aria-hidden className="mb-5 size-12 text-[#C5A675]" strokeWidth={1.25} />
            <Heading index="۰۴ ‌ / ‌ ۲۱ دسامبر" title="شب یلدا، ساعت ۱۸:۰۰ تهران" />
            <div className="grid gap-4 leading-9 md:grid-cols-2 md:gap-12 md:text-lg">
              <p>قفل نامه‌ها باز شد. حالا نوبت صاحبان ۸۲٬۷۰۴ سفره بود که برگردند و نامه‌هایشان را بخوانند. تنها نسخه‌ی فعالِ فرانت از پس این همه درخواست برنیامد و به‌جای صفحه‌ی سایت، خطاهای ۵۰۰ و ۵۰۲ ظاهر شدند.</p>
              <p>همان شب پنج نسخه‌ی فرانت، از <bdi>yalda-web-r1</bdi> تا <bdi>yalda-web-r5</bdi>، پشت یک لودبالانسر قرار گرفتند تا درخواست‌ها بینشان تقسیم شود. این چیدمان ماند. آن شب برای هادی یک درس داشت. پیش از شلوغی بعدی باید تمام مراحل ورود صاحب سفره با تعداد زیادی درخواست هم‌زمان آزمایش شود.</p>
            </div>
            <h3 className="mt-9 mb-4 text-lg font-bold text-gold">آخرین آمار Umami هنگام خاموشی</h3>
            <Stats>
              <div><b>۱٬۲۹۶٬۵۱۶</b>بازدید</div>
              <div><b>۳٬۴۹۰٬۸۱۹</b>بازدید صفحه</div>
              <div><b>۸۷۹٬۲۹۷</b>بازدیدکننده‌ی یکتا</div>
              <div><b>۹۴٫۸٪</b>موبایل</div>
              <div><b>۹۲٫۱٪</b>ایران</div>
            </Stats>
          </div>
        </section>

        <div className={width + " divide-y"}>
          <section id="money" className={section}>
            <Heading index="۰۵ ‌ / ‌ حساب‌وکتاب" title="پول و هزینه" />
            <div className="grid gap-5 md:grid-cols-2">
              <article className={ledger}>
                <h3>فروش چیدنی در ۲۱ دسامبر</h3>
                <table>
                  <thead>
                    <tr><th>تا ساعت</th><th>خرید</th><th>میلیون تومان</th></tr>
                  </thead>
                  <tbody>
                    <tr><td>۱۴:۵۲</td><td>۹۰۴</td><td>۵۷٫۴۱</td></tr>
                    <tr><td>۲۳:۵۲</td><td>۱٬۰۱۹</td><td>۶۶٫۸۱</td></tr>
                  </tbody>
                </table>
                <p>جدول، مجموع خریدها و مبلغ فروش را تا دو ساعت مختلف همان روز نشان می‌دهد. فردای یلدا هادی گفت «فروش رو ببند» و فروش چیدنی‌های پولی متوقف شد.</p>
              </article>
              <article className={ledger}>
                <h3>دارمت و سرور به تومان</h3>
                <table>
                  <tbody>
                    <tr><td>درآمد دارمت تا ۲۱ دسامبر</td><td>۸۴٬۱۸۱٬۵۹۱</td></tr>
                    <tr><td>بعد از کسر ۳۰٪ به گفته‌ی هادی</td><td>۵۸٬۹۲۷٬۱۱۴</td></tr>
                    <tr><td>هزینه‌ی سرور آذر</td><td>۲٬۳۴۱٬۷۲۳</td></tr>
                    <tr><td>فاکتور سرور دوره‌ی بعد</td><td>۴٬۵۸۹٬۲۰۰</td></tr>
                  </tbody>
                </table>
                <p>درآمد دارمت و فروش چیدنی جدا گزارش شده‌اند و با هم جمع نشده‌اند. درآمد سایت از تبلیغ یکتانت هم فقط ۱۱۲ تومان بود.</p>
              </article>
            </div>
          </section>
          <section id="lessons" className={section}>
            <Heading index="۰۶ ‌ / ‌ آنچه ماند" title="آنچه هادی از یلدا آموخت" />
            <ul className="grid gap-4 leading-8 md:grid-cols-2 [&>li]:rounded-2xl
              [&>li]:border [&>li]:bg-card [&>li]:p-5 [&>li]:before:ml-3 [&>li]:before:inline-block
              [&>li]:before:size-2 [&>li]:before:rotate-45 [&>li]:before:bg-[#C5A675]">
              <li><strong className="text-gold">حریم نامه‌ها خط قرمز است.</strong> حتی وقتی پای یک دوست در میان بود و وقت تنگ بود، هادی هش رمز و پایگاه داده را در اختیار کسی نگذاشت.</li>
              <li>وقتی هادی می‌گفت «بفرست»، منظورش انتشار نسخه‌ی تازه و نگه داشتن نسخه‌ی قبلی بود.</li>
              <li>فقط هادی ظرفیت را بالا می‌برد. وقت شلوغی هم می‌شد ساخت سفره‌ی تازه را موقتاً بست.</li>
              <li>هادی هر تغییر ظاهری را فقط وقتی نهایی می‌دانست که آن را روی گوشی خودش دیده و تأیید کرده باشد.</li>
              <li>هادی واژه‌های فارسی سایت را یکی‌یکی انتخاب می‌کرد. به گفته‌ی او، «نام کاربری» جای «یوزرنیم» را می‌گرفت.</li>
              <li>به تصمیم هادی، تبلیغ و اسکریپت‌های ردیابی جایی در سایت ندارند.</li>
            </ul>
          </section>
        </div>
      </main>
      <footer className="border-t bg-linear-to-t from-[#334B3C]/45 py-14 text-center">
        <div className="mx-auto max-w-2xl space-y-4 px-5 leading-9">
          <h2 className="text-2xl font-extrabold text-gold">قصه‌ی سفره هنوز تمام نشده</h2>
          <p>حالا شمارش معکوس بزرگ سایت تا ۱ اسفند ادامه دارد، «تا چیدن هفت‌سین». زیر آن، شمارش معکوس کوچک‌تری زمان باقی‌مانده تا تحویل سال ۱۴۰۶ را نشان می‌دهد. نوروز در راه است.</p>
          <p>هادی هنوز درباره‌ی انتخاب لوگو، صف ساخت سفره و مدت نگهداری نامه‌ها تصمیم نگرفته است. تصمیم درباره‌ی سرور ارزان‌تر هم مانده برای بعد از آزمون ۱۱ دی.</p>
          <div className="pt-5 text-sm text-muted-foreground"><bdi>decomysofreh.ir</bdi> ‌ / ‌ ۹ تا ۲۶ دسامبر ۲۰۲۶</div>
        </div>
      </footer>
    </div>
  )
}
