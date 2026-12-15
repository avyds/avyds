import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftIcon, ShieldCheckIcon } from "@/components/ui/icons";

export const metadata: Metadata = {
  title: "حریم خصوصی سیگنالو — داده‌ها، کوکی‌ها و حقوق شما",
  description:
    "سیاست حریم خصوصی سیگنالو: چه داده‌هایی (حساب، مصرف، گزارش‌ها، لاگ فنی) جمع می‌کنیم، چرا استفاده می‌کنیم، کوکی تمدید امن و ذخیره‌سازی محلی، عدم فروش داده، پرداخت زرین‌پال، حذف حساب و حقوق شما.",
  keywords: [
    "حریم خصوصی سیگنالو",
    "حفاظت داده سیگنالو",
    "حذف حساب سیگنالو",
    "کوکی سیگنالو",
  ],
  alternates: { canonical: "/privacy" },
  openGraph: {
    type: "website",
    locale: "fa_IR",
    url: "/privacy",
    siteName: "سیگنالو",
    title: "حریم خصوصی سیگنالو",
    description: "شفاف درباره داده‌های شما: چه چیزی نگه می‌داریم و چرا.",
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
          name: "حریم خصوصی سیگنالو",
          url: "/privacy",
          dateModified: "2026-11-21",
          inLanguage: "fa",
        }),
      }}
    />
  );
}

const toc = [
  { id: "data", t: "۱. داده‌هایی که جمع می‌کنیم" },
  { id: "purpose", t: "۲. چرا از داده‌ها استفاده می‌کنیم" },
  { id: "cookies", t: "۳. کوکی‌ها و ذخیره‌سازی محلی" },
  { id: "sharing", t: "۴. اشتراک‌گذاری داده" },
  { id: "retention", t: "۵. نگهداری و حذف داده" },
  { id: "security", t: "۶. امنیت" },
  { id: "rights", t: "۷. حقوق شما" },
  { id: "contact", t: "۸. تماس" },
];

export default function PrivacyPage() {
  return (
    <>
      <JsonLd />
      <section
        aria-labelledby="privacy-hero"
        className="relative overflow-hidden rounded-[2rem] border border-line bg-paper p-6 shadow-card sm:p-8 lg:p-10"
      >
        <div className="relative max-w-3xl">
          <p className="eyebrow">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-mint-500"
            />
            حریم خصوصی
          </p>
          <h1
            id="privacy-hero"
            className="mt-3 text-3xl font-black leading-[1.4] tracking-tight text-ink sm:text-4xl"
          >
            داده‌های شما، امانت ماست
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-8 text-muted sm:text-[15px] sm:leading-9">
            این صفحه دقیقاً توضیح می‌دهد چه داده‌ای جمع می‌کنیم، هر کدام به چه
            دردی می‌خورد، چه چیزی را نگه نمی‌داریم و چطور می‌توانید حسابتان را
            حذف کنید. داده‌های شما را نمی‌فروشیم و با هیچ تبلیغ‌کننده‌ای به
            اشتراک نمی‌گذاریم.
          </p>
          <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-line bg-canvas/60 px-4 py-1.5 text-xs font-bold text-muted">
            <ShieldCheckIcon className="h-4 w-4 text-mint-700" />
            آخرین به‌روزرسانی: ۳۰ آبان ۱۴۰۵
          </p>
        </div>
      </section>

      <nav
        aria-label="فهرست حریم خصوصی"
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
          aria-labelledby="data"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="data" className="section-heading text-xl">
            ۱. داده‌هایی که جمع می‌کنیم
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <p>فقط داده‌هایی را نگه می‌داریم که برای ارائه سرویس لازم است:</p>
            <ul className="list-disc space-y-1.5 ps-5">
              <li>
                <strong className="text-ink">داده حساب:</strong> ایمیل، گذرواژه
                (به‌صورت امن و غیرقابل بازگشت ذخیره می‌شود) و وضعیت اشتراک شما.
              </li>
              <li>
                <strong className="text-ink">داده مصرف و سهمیه:</strong> تعداد
                پیش‌بینی‌های روزانه و ماهانه، سقف‌های پلن و وضعیت صف اجرا برای
                اعمال سهمیه‌های رایگان و حرفه‌ای.
              </li>
              <li>
                <strong className="text-ink">گزارش‌ها:</strong> پارامترهای تحلیل
                (نماد، بازه، نوع تحلیل و روش) و نتایج تولیدشده تا بتوانید
                سوابقتان را ببینید و ما کیفیت موتور را پایش کنیم.
              </li>
              <li>
                <strong className="text-ink">لاگ فنی:</strong> خطاهای سمت
                سرور، شناسه درخواست و رویدادهای امنیتی (مثل تلاش‌های ناموفق
                ورود) برای عیب‌یابی و جلوگیری از سوءاستفاده.
              </li>
            </ul>
            <p>
              داده کارت بانکی یا اطلاعات حساب بانکی شما هرگز به سرورهای سیگنالو
              نمی‌رسد؛ پرداخت کاملاً در درگاه زرین‌پال انجام می‌شود (بخش ۴).
            </p>
          </div>
        </section>

        <section
          aria-labelledby="purpose"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="purpose" className="section-heading text-xl">
            ۲. چرا از داده‌ها استفاده می‌کنیم
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <ul className="list-disc space-y-1.5 ps-5">
              <li>ساخت و نگهداری حساب، ورود امن و اعمال سهمیه پلن شما.</li>
              <li>تولید گزارش، نمایش سوابق و پیگیری مصرف در داشبورد.</li>
              <li>
                پایش پایداری و کیفیت موتور، رفع خطا و جلوگیری از تقلب و
                سوءاستفاده از سهمیه‌ها.
              </li>
              <li>
                اطلاع‌رسانی‌های ضروری سرویس (تغییر مهم شرایط، اختلال گسترده یا
                پیگیری درخواست پشتیبانی شما).
              </li>
            </ul>
            <p>
              از داده‌های شما برای تبلیغات هدفمند استفاده نمی‌کنیم و پروفایل
              رفتاری برای فروش به شخص ثالث نمی‌سازیم.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="cookies"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="cookies" className="section-heading text-xl">
            ۳. کوکی‌ها و ذخیره‌سازی محلی
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <p>
              نشست ورود شما با دو سازوکار فنی مدیریت می‌شود: توکن دسترسی
              کوتاه‌مدت فقط در حافظه مرورگر نگه‌داری می‌شود (با بستن صفحه یا
              انقضا از بین می‌رود) و تمدید آن با یک کوکی امن HttpOnly انجام
              می‌شود که با جاوا اسکریپت قابل خواندن نیست و فقط برای همان دامنه
              ارسال می‌شود.
            </p>
            <p>
              تنظیمات ظاهری نمودار (مثل لایه‌های روشن/خاموش چارت) به‌صورت محلی
              در localStorage مرورگر خودتان ذخیره می‌شود و به سرور ارسال
              نمی‌گردد؛ با پاک کردن داده سایت در مرورگر، این تنظیمات هم پاک
              می‌شود.
            </p>
            <p>
              از کوکی تبلیغاتی یا ردیاب شخص ثالث استفاده نمی‌کنیم. اگر مرورگر
              کوکی‌های ضروری نشست را مسدود کند، ورود به حساب کار نخواهد کرد.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="sharing"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="sharing" className="section-heading text-xl">
            ۴. اشتراک‌گذاری داده
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <p>
              داده‌های شما را نمی‌فروشیم، اجاره نمی‌دهیم و با هیچ تبلیغ‌کننده،
              کارگزار داده یا شبکه اجتماعی به اشتراک نمی‌گذاریم. تنها
              اشتراک‌گذاری ما موارد زیر است:
            </p>
            <ul className="list-disc space-y-1.5 ps-5">
              <li>
                <strong className="text-ink">درگاه پرداخت زرین‌پال:</strong>{" "}
                هنگام خرید پلن حرفه‌ای، برای تکمیل تراکنش به درگاه امن
                زرین‌پال منتقل می‌شوید و اطلاعات پرداخت را مستقیماً در همان
                درگاه وارد می‌کنید. ما فقط نتیجه تراکنش (موفق/ناموفق و شماره
                پیگیری) را دریافت می‌کنیم.
              </li>
              <li>
                <strong className="text-ink">الزامات قانونی:</strong> در صورت
                حکم معتبر قضایی، به حداقل لازم و در چارچوب قانون پاسخ می‌دهیم.
              </li>
            </ul>
          </div>
        </section>

        <section
          aria-labelledby="retention"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="retention" className="section-heading text-xl">
            ۵. نگهداری و حذف داده
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <p>
              داده حساب و گزارش‌ها را تا زمانی که حسابتان فعال است نگه
              می‌داریم. لاگ‌های فنی به‌صورت دوره‌ای و خودکار حذف یا
              ناشناس‌سازی می‌شوند.
            </p>
            <p>
              هر زمان بخواهید می‌توانید از بخش پروفایل داخل داشبورد، گزینه حذف
              حساب را انتخاب کنید: با ثبت درخواست، دسترسی شما بلافاصله غیرفعال
              و همه نشست‌ها بسته می‌شود. سوابق مالی (رسید پرداخت‌ها) طبق
              الزامات قانونی و حسابداری برای مدت لازم حفظ می‌شود ولی برای
              تبلیغات یا تحلیل رفتاری استفاده نخواهد شد.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="security"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="security" className="section-heading text-xl">
            ۶. امنیت
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <p>
              همه ارتباط‌ها روی اتصال امن (HTTPS) انجام می‌شود، گذرواژه‌ها
              به‌صورت یک‌طرفه و امن ذخیره می‌شوند و دسترسی به داده‌ها محدود به
              افراد مجاز تیم است. با این حال هیچ سامانه‌ای صددرصد نفوذناپذیر
              نیست؛ پس رمز قوی و یکتا انتخاب کنید و آن را با کسی به اشتراک
              نگذارید.
            </p>
            <p>
              اگر رخنه امنیتی یا دسترسی غیرمجازی دیدید، فوراً از صفحه{" "}
              <Link href="/contact" className="link-quiet">
                تماس با ما
              </Link>{" "}
              اطلاع دهید تا بررسی و در صورت نیاز، طبق قانون اطلاع‌رسانی کنیم.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="rights"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="rights" className="section-heading text-xl">
            ۷. حقوق شما
          </h2>
          <div className="mt-3 space-y-2 text-[13px] leading-8 text-muted">
            <ul className="list-disc space-y-1.5 ps-5">
              <li>
                <strong className="text-ink">دسترسی:</strong> سوابق و گزارش‌های
                خود را هر وقت بخواهید از داشبورد ببینید.
              </li>
              <li>
                <strong className="text-ink">اصلاح:</strong> اطلاعات نادرست
                حساب را از پروفایل اصلاح کنید یا از پشتیبانی بخواهید.
              </li>
              <li>
                <strong className="text-ink">حذف:</strong> با حذف حساب از بخش
                پروفایل، داده‌های عملیاتی شما حذف یا ناشناس می‌شود (به‌جز
                سوابق مالی قانونی).
              </li>
              <li>
                <strong className="text-ink">اعتراض:</strong> اگر فکر می‌کنید
                داده‌ای اشتباه نگه‌داری یا استفاده شده، به پشتیبانی پیام دهید
                تا بررسی و اصلاح شود.
              </li>
            </ul>
          </div>
        </section>

        <section
          aria-labelledby="contact"
          className="scroll-mt-24 rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <h2 id="contact" className="section-heading text-xl">
            ۸. تماس
          </h2>
          <p className="mt-3 text-[13px] leading-8 text-muted">
            برای سؤال درباره این سیاست، درخواست دسترسی/اصلاح/حذف یا گزارش مشکل
            امنیتی، از صفحه{" "}
            <Link href="/contact" className="link-quiet">
              تماس با ما
            </Link>{" "}
            با ایمیل پشتیبانی در ارتباط باشید. در پیام، ایمیل ثبت‌نامی حسابتان
            و موضوع «حریم خصوصی» را بنویسید تا سریع‌تر بررسی شود.
          </p>
        </section>
      </div>

      <section
        aria-labelledby="privacy-cta"
        className="mt-8 rounded-[2rem] border border-mint-200 bg-mint-50 p-6 text-center shadow-card sm:p-10"
      >
        <h2
          id="privacy-cta"
          className="mx-auto max-w-xl text-2xl font-black leading-snug text-ink"
        >
          با خیال راحت شروع کنید
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-8 text-muted">
          پلن رایگان بدون کارت بانکی فعال می‌شود و هر وقت بخواهید می‌توانید
          حسابتان را از پروفایل حذف کنید.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <Link href="/register" className="btn-primary">
            ساخت حساب رایگان
            <ArrowLeftIcon className="h-4 w-4" />
          </Link>
          <Link href="/terms" className="btn-secondary">
            خواندن شرایط استفاده
          </Link>
        </div>
      </section>
    </>
  );
}
