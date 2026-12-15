import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftIcon, ShieldCheckIcon } from "@/components/ui/icons";

export const metadata: Metadata = {
  title: "شرایط استفاده سیگنالو — قوانین حساب، پلن‌ها و مسئولیت‌ها",
  description:
    "شرایط استفاده از سیگنالو: تعاریف، شرایط حساب، شرح خدمات و سهمیه‌ها (رایگان و حرفه‌ای ۱۹۰ هزار تومان)، پرداخت امن زرین‌پال، استفاده منصفانه، سلب مسئولیت مالی و محدودیت مسئولیت.",
  keywords: [
    "شرایط استفاده سیگنالو",
    "قوانین سیگنالو",
    "سلب مسئولیت مالی",
    "شرایط اشتراک سیگنالو",
  ],
  alternates: { canonical: "/terms" },
  openGraph: {
    type: "website",
    locale: "fa_IR",
    url: "/terms",
    siteName: "سیگنالو",
    title: "شرایط استفاده سیگنالو",
    description: "قوانین شفاف استفاده از حساب، پلن‌ها و گزارش‌های سیگنالو.",
  },
  robots: { index: true, follow: true },
};

function JsonLd() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "WebPage",
          name: "شرایط استفاده سیگنالو",
          url: "/terms",
          dateModified: "2026-11-21",
          inLanguage: "fa",
        }),
      }}
    />
  );
}

const toc = [
  { id: "definitions", t: "۱. تعاریف" },
  { id: "account", t: "۲. حساب کاربری و شرایط سنی" },
  { id: "services", t: "۳. شرح خدمات و سهمیه‌ها" },
  { id: "billing", t: "۴. پرداخت، تمدید و لغو" },
  { id: "fair-use", t: "۵. استفاده منصفانه و ممنوعه‌ها" },
  { id: "ip", t: "۶. مالکیت معنوی و JSON خام" },
  { id: "disclaimer", t: "۷. سلب مسئولیت مالی" },
  { id: "liability", t: "۸. محدودیت مسئولیت" },
  { id: "suspension", t: "۹. تعلیق و فسخ" },
  { id: "changes", t: "۱۰. تغییرات شرایط" },
  { id: "contact", t: "۱۱. تماس" },
];

export default function TermsPage() {
  return (
    <>
      <JsonLd />
      <section
        aria-labelledby="terms-hero"
        className="relative overflow-hidden rounded-[2rem] border border-line bg-paper p-6 shadow-card sm:p-8 lg:p-10"
      >
        <div className="relative max-w-3xl">
          <p className="eyebrow">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-mint-500"
            />
            شرایط استفاده
          </p>
          <h1
            id="terms-hero"
            className="mt-3 text-3xl font-black leading-[1.4] tracking-tight text-ink sm:text-4xl"
          >
            قوانین شفاف استفاده از سیگنالو
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-8 text-muted sm:text-[15px] sm:leading-9">
            با ساخت حساب یا استفاده از سیگنالو، این شرایط را می‌پذیرید. متن را
            ساده و بدون پیچیدگی حقوقی نوشته‌ایم تا دقیقاً بدانید چه چیزی
            می‌گیرید، چه چیزی پرداخت می‌کنید و مسئولیت هر طرف چیست.
          </p>
          <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-line bg-canvas/60 px-4 py-1.5 text-xs font-bold text-muted">
            <ShieldCheckIcon className="h-4 w-4 text-mint-700" />
            آخرین به‌روزرسانی: ۳۰ آبان ۱۴۰۵
          </p>
        </div>
      </section>

      <nav
        aria-label="فهرست شرایط استفاده"
        className="mt-8 rounded-[1.75rem] border border-line bg-paper p-5 shadow-card sm:p-6"
      >
        <h2 className="text-sm font-black text-ink">فهرست این صفحه</h2>
        <ol className="mt-3 grid gap-2 sm:grid-cols-2">
          {toc.map((item) => (
            <li key={item.id}>
              <a href={`#${item.id}`} className="link-quiet text-[13px]">
                {item.t}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="mt-8 space-y-4">
        <section
          aria-labelledby="definitions"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="definitions" className="section-heading text-xl">
            ۱. تعاریف
          </h2>
          <ul className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <li>
              <strong className="text-ink">سیگنالو:</strong> پلتفرم تحلیل و
              پیش‌بینی بازار که گزارش‌های چندلایه (تکنیکال، بنیادی، کندل و
              اندیکاتور) با مدل‌های ML و DL ارائه می‌کند.
            </li>
            <li>
              <strong className="text-ink">کاربر:</strong> هر شخص حقیقی که حساب
              می‌سازد و از خدمات استفاده می‌کند.
            </li>
            <li>
              <strong className="text-ink">اشتراک:</strong> یکی از دو پلن رایگان
              یا حرفه‌ای که سقف مصرف (پیش‌بینی ماهانه/روزانه، کندل، اجرای
              هم‌زمان) را تعیین می‌کند.
            </li>
            <li>
              <strong className="text-ink">گزارش:</strong> خروجی هر تحلیل شامل
              سیگنال، سطوح ریسک، جدول مدل‌ها، هشدارها، نمودار و JSON خام.
            </li>
          </ul>
        </section>

        <section
          aria-labelledby="account"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="account" className="section-heading text-xl">
            ۲. حساب کاربری و شرایط سنی
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <p>
              برای استفاده از سیگنالو باید حداقل ۱۸ سال داشته باشید و با یک
              ایمیل معتبر ثبت‌نام کنید. هر شخص فقط یک حساب فعال دارد و مسئولیت
              حفظ محرمانگی رمز عبور با شماست.
            </p>
            <p>
              اگر فعالیت مشکوکی در حسابتان دیدید (ورود ناشناس یا تغییر تنظیمات)،
              فوراً رمز را عوض کنید و به{" "}
              <Link href="/contact" className="link-quiet">
                پشتیبانی
              </Link>{" "}
              اطلاع دهید. اطلاعات دقیقی که هنگام ثبت‌نام می‌دهید، شرط ادامه
              خدمات است.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="services"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="services" className="section-heading text-xl">
            ۳. شرح خدمات و سهمیه‌ها
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <p>
              سیگنالو ابزار تحلیل بازار است، نه مجری معامله: نماد را انتخاب
              می‌کنید، موتور تحلیل می‌کند و گزارش استاندارد تحویل می‌دهد.
              سهمیه‌ها به‌صورت زیر است و در داشبورد (بخش مصرف و سهمیه) همیشه
              قابل مشاهده است:
            </p>
            <ul className="space-y-1.5">
              <li>
                <strong className="text-ink">رایگان:</strong> ۲۰ پیش‌بینی در
                ماه، ۵ در روز، حداکثر ۱٬۰۰۰ کندل در هر تحلیل، ۲ اجرای هم‌زمان.
              </li>
              <li>
                <strong className="text-ink">حرفه‌ای:</strong> ۵۰۰ پیش‌بینی در
                ماه، ۵۰ در روز، حداکثر ۵٬۰۰۰ کندل در هر تحلیل، ۵ اجرای هم‌زمان
                با اولویت صف.
              </li>
            </ul>
            <p>
              سهمیه روزانه هر روز و سهمیه ماهانه در شروع دوره اشتراک ریست
              می‌شود. جزئیات کامل در صفحه{" "}
              <Link href="/pricing" className="link-quiet">
                قیمت‌گذاری
              </Link>{" "}
              آمده و همان مبنای محاسبه است.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="billing"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="billing" className="section-heading text-xl">
            ۴. پرداخت، تمدید و لغو
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <p>
              پلن حرفه‌ای ۱۹۰٬۰۰۰ تومان برای یک دوره ۳۰ روزه است و پرداخت فقط
              از طریق درگاه امن زرین‌پال انجام می‌شود. مبلغ نهایی همان است که در
              درگاه می‌بینید؛ هیچ هزینه پنهان یا کارمزد اضافه‌ای در سیگنالو
              دریافت نمی‌شود.
            </p>
            <p>
              پرداخت ناموفق یا لغوشده هیچ تغییری در پلن فعلی ایجاد نمی‌کند و
              سهمیه‌هایتان دست‌نخورده می‌ماند. اگر مبلغی کسر شده ولی اشتراک
              فعال نشده است، با شماره پیگیری زرین‌پال به پشتیبانی پیام دهید تا
              بررسی شود.
            </p>
            <p>
              تمدید خودکار وجود ندارد: با پایان دوره ۳۰ روزه و عدم تمدید، حساب
              به‌صورت خودکار به پلن رایگان برمی‌گردد و گزارش‌ها و داده‌های قبلی
              حفظ می‌شود.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="fair-use"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="fair-use" className="section-heading text-xl">
            ۵. استفاده منصفانه و ممنوعه‌ها
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <p>موارد زیر ممنوع است و می‌تواند به تعلیق حساب منجر شود:</p>
            <ul className="list-disc space-y-1.5 ps-5">
              <li>
                دور زدن سهمیه‌ها (ساخت حساب‌های متعدد، اشتراک‌گذاری حساب یا
                سوءاستفاده از زیرساخت صف و API).
              </li>
              <li>
                استخراج انبوه، بازنشر خودکار یا فروش مجدد گزارش‌ها و داده‌های
                سیگنالو بدون اجازه کتبی.
              </li>
              <li>
                حمله به سرویس، مهندسی معکوس موتور، یا هر فعالیتی که امنیت و
                پایداری سرویس را تهدید کند.
              </li>
              <li>
                استفاده از سیگنالو برای فریب دیگران، از جمله جا زدن خروجی‌ها به‌
                عنوان «سود تضمینی».
              </li>
            </ul>
          </div>
        </section>

        <section
          aria-labelledby="ip"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="ip" className="section-heading text-xl">
            ۶. مالکیت معنوی و JSON خام
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <p>
              موتور، مدل‌ها، طراحی گزارش‌ها، متون آموزشی و نام و نشان سیگنالو
              متعلق به سیگنالو است. با خرید اشتراک، مالکیتی منتقل نمی‌شود؛ فقط
              حق استفاده شخصی و غیرانحصاری از خدمات در چارچوب سهمیه‌ها را
              می‌گیرید.
            </p>
            <p>
              JSON خام هر گزارش را می‌توانید برای بررسی شخصی، حسابرسی مستقل یا
              مستندسازی تصمیم‌های خودتان نگه دارید و استفاده کنید، مشروط بر
              اینکه بازنشر عمومی یا تجاری آن بدون ذکر منبع و اجازه نباشد.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="disclaimer"
          className="scroll-mt-24 rounded-[1.75rem] border border-amber-200 bg-amber-50/60 p-6 shadow-card sm:p-8"
        >
          <h2 id="disclaimer" className="section-heading text-xl">
            ۷. سلب مسئولیت مالی
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <p>
              خروجی‌های سیگنالو صرفاً آموزشی و تحلیلی‌اند و به هیچ‌وجه توصیه
              سرمایه‌گذاری، پیشنهاد خرید/فروش یا تضمین سود محسوب نمی‌شوند.
              بازارهای مالی ذاتاً پرریسک‌اند و ممکن است کل سرمایه درگیر را از
              دست بدهید.
            </p>
            <p>
              تصمیم هر معامله و مسئولیت کامل آن با شماست. همیشه با مدیریت
              سرمایه، حد ضرر و مبلغی معامله کنید که توان از دست دادنش را
              دارید و در صورت نیاز با مشاور مالی دارای مجوز مشورت کنید.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="liability"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="liability" className="section-heading text-xl">
            ۸. محدودیت مسئولیت
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <p>
              سیگنالو سرویس را «همان‌طور که هست» ارائه می‌کند و با وجود تلاش
              برای دقت و پایداری، اختلال موقت، تأخیر داده یا خطای مدل ممکن است
              رخ دهد. در هیچ صورت مسئولیت سیگنالو بابت زیان‌های معاملاتی،
              سود ازدست‌رفته یا خسارت غیرمستقیم بیش از مبلغ پرداختی شما برای
              دوره جاری اشتراک نخواهد بود.
            </p>
            <p>
              برای کاربران پلن رایگان که پرداختی نداشته‌اند، تنها تعهد سیگنالو
              تلاش متعارف برای ارائه سرویس پایدار است.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="suspension"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="suspension" className="section-heading text-xl">
            ۹. تعلیق و فسخ
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <p>
              در صورت نقض این شرایط (از جمله موارد بخش ۵)، سیگنالو می‌تواند پس
              از اخطار یا در موارد اضطراری بدون اخطار قبلی، حساب را موقتاً
              تعلیق یا برای همیشه مسدود کند. در صورت رفع تخلف، دسترسی بازگردانده
              می‌شود.
            </p>
            <p>
              شما هر زمان می‌توانید از بخش پروفایل داشبورد درخواست حذف حساب
              ثبت کنید؛ با ثبت درخواست، دسترسی بلافاصله غیرفعال و همه نشست‌ها
              بسته می‌شود و سوابق مالی طبق الزامات قانونی حفظ می‌گردد.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="changes"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="changes" className="section-heading text-xl">
            ۱۰. تغییرات شرایط
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <p>
              این شرایط ممکن است با توسعه محصول به‌روز شود. نسخه جدید با تاریخ
              به‌روزرسانی در همین صفحه منتشر می‌شود و برای تغییرات مهم، داخل
              داشبورد یا ایمیل اطلاع‌رسانی می‌کنیم. ادامه استفاده پس از انتشار
              نسخه جدید به معنای پذیرش آن است.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="contact"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="contact" className="section-heading text-xl">
            ۱۱. تماس
          </h2>
          <p className="mt-3 text-[13px] leading-8 text-muted">
            برای سؤال درباره این شرایط، مغایرت پرداخت یا درخواست‌های حقوقی، از
            صفحه{" "}
            <Link href="/contact" className="link-quiet">
              تماس با ما
            </Link>{" "}
            با ایمیل پشتیبانی در ارتباط باشید. لطفاً موضوع پیام را «شرایط
            استفاده» بنویسید تا سریع‌تر بررسی شود.
          </p>
        </section>
      </div>

      <section
        aria-labelledby="terms-cta"
        className="mt-8 rounded-[2rem] border border-mint-200 bg-mint-50 p-6 text-center shadow-card sm:p-10"
      >
        <h2
          id="terms-cta"
          className="mx-auto max-w-xl text-2xl font-black leading-snug text-ink"
        >
          با قوانین موافقید؟ رایگان شروع کنید
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-8 text-muted">
          ۲۰ پیش‌بینی ماهانه، بدون کارت بانکی و بدون تعهد؛ هر وقت آماده شدید،
          حرفه‌ای شوید.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <Link href="/register" className="btn-primary">
            ساخت حساب رایگان
            <ArrowLeftIcon className="h-4 w-4" />
          </Link>
          <Link href="/pricing" className="btn-secondary">
            دیدن پلن‌ها
          </Link>
        </div>
      </section>
    </>
  );
}
