import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftIcon, ShieldCheckIcon, SparkIcon } from "@/components/ui/icons";

export const metadata: Metadata = {
  title: "درباره سیگنالو — مأموریت، ارزش‌ها و مسیر محصول",
  description:
    "سیگنالو با هدف شفاف‌سازی تصمیم‌های بازار ساخته شده است: ترکیب تحلیل تکنیکال، بنیادی و مدل‌های یادگیری ماشین در یک گزارش قابل راستی‌آزمایی، بدون جعبه سیاه و بدون وعده سود تضمینی.",
  keywords: ["درباره سیگنالو", "مأموریت سیگنالو", "تیم سیگنالو", "شفافیت در ترید"],
  alternates: { canonical: "/about" },
  openGraph: {
    type: "website",
    locale: "fa_IR",
    url: "/about",
    siteName: "سیگنالو",
    title: "درباره سیگنالو",
    description: "شفاف‌سازی تصمیم‌های بازار با تحلیل چندلایه و هوش مصنوعی.",
  },
  robots: { index: true, follow: true },
};

const values = [
  {
    title: "شفافیت به‌جای جعبه سیاه",
    body: "هر عدد یک دلیل دارد: جدول مدل‌ها با معیارها، هشدارهای فارسی و داده خام JSON. اگر مدلی رد شود یا خبری نباشد، پنهان نمی‌کنیم؛ اعلام می‌کنیم.",
  },
  {
    title: "ریسک اول، سود بعد",
    body: "هیچ سیگنالی بدون حد ضرر، سطح ریسک و ریسک‌به‌ریوارد صادر نمی‌شود. اگر شرایط مناسب نباشد، پاسخ ما «بدون ورود» است — و این خودش یک تصمیم ارزشمند است.",
  },
  {
    title: "بدون وعده تضمینی",
    body: "بازار ذاتاً نامطمئن است. ما دقت را با معیار (R²، دقت جهت) نشان می‌دهیم، نه با شعار. اعداد نمونه آموزشی‌اند، نه توصیه مالی.",
  },
  {
    title: "سرعت بدون قربانی کیفیت",
    body: "گزارش در چند ثانیه آماده می‌شود ولی گیت کیفیت هیچ مدلی را قربانی سرعت نمی‌کند؛ مدل ضعیف کنار گذاشته می‌شود حتی اگر زمان ببرد.",
  },
];

const timeline = [
  {
    t: "ایده",
    d: "شروع از یک سؤال ساده: چرا ابزارهای تحلیل یا خیلی سطحی‌اند یا خیلی پیچیده؟ تصمیم گرفتیم هر دو را در یک موتور جمع کنیم.",
  },
  {
    t: "موتور چندلایه",
    d: "ترکیب تکنیکال، بنیادی، کندل و اندیکاتور با دو خانواده مدل ML و DL + گیت کیفیت و جدول شفاف مدل‌ها.",
  },
  {
    t: "نمودار تعاملی و استراتژی",
    d: "افزودن چارت چندلایه با قابلیت روشن/خاموش، حالت استراتژی آماده، سفارش‌های ورود و هشدارهای جدا.",
  },
  {
    t: "امروز",
    d: "نسخه وب پایدار با پلن رایگان و حرفه‌ای، بلاگ آموزشی، پرداخت زرین‌پال و پنل مدیریت. مسیر بعدی: استراتژی‌های بیشتر و پوشش بازارهای جدید.",
  },
];

function JsonLd() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "سیگنالو",
          alternateName: "Signalo",
          url: "/",
          description: "پیش‌بینی بازار با تحلیل تکنیکال و مدل‌های یادگیری ماشین",
        }),
      }}
    />
  );
}

export default function AboutPage() {
  return (
    <>
      <JsonLd />
      <section aria-labelledby="about-hero" className="relative overflow-hidden rounded-[2rem] border border-line bg-paper p-6 shadow-card sm:p-8 lg:p-10">
        <div className="relative max-w-3xl">
          <p className="eyebrow">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-mint-500" />
            درباره ما
          </p>
          <h1 id="about-hero" className="mt-3 text-3xl font-black leading-[1.4] tracking-tight text-ink sm:text-4xl">
            سیگنالو برای شفاف‌سازی تصمیم‌های بازار ساخته شده است
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-8 text-muted sm:text-[15px] sm:leading-9">
            ما یک تیم کوچک محصول و مهندسی هستیم که از شایعه‌محوری در بازار خسته
            شد. سیگنالو را ساختیم تا به‌جای «پیش‌گویی»، «گزارش قابل
            راستی‌آزمایی» بدهیم: هر سیگنال با دلیل، هر مدل با معیار و هر ریسک
            با عدد. این صفحه مأموریت، ارزش‌ها و مسیر ماست — به‌زودی اطلاعات
            کامل تیم و راه‌های تماس رسمی را همین‌جا منتشر می‌کنیم.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link href="/register" className="btn-primary">
              شروع رایگان
              <ArrowLeftIcon className="h-4 w-4" />
            </Link>
            <Link href="/contact" className="btn-secondary">
              تماس با ما
            </Link>
          </div>
        </div>
      </section>

      <section aria-labelledby="about-mission" className="mt-10 grid gap-4 lg:grid-cols-2">
        <article className="rounded-2xl border border-line bg-paper p-6 shadow-card">
          <h2 id="about-mission" className="flex items-center gap-2 text-xl font-black text-ink">
            <SparkIcon className="h-5 w-5 text-mint-700" />
            مأموریت ما
          </h2>
          <p className="mt-3 text-sm leading-8 text-muted">
            کمک به تریدرهای ایرانی و فارسی‌زبان برای تصمیم‌گیری calm و
            داده‌محور در بازارهای پرنوسان. ما باور داریم ابزار خوب، ابزاری است
            که «نه» گفتن را هم بلد باشد: وقتی اطمینان پایین است، سیگنال «بدون
            ورود» صادر می‌کند و سرمایه شما را از یک معامله بد نجات می‌دهد.
          </p>
          <ul className="mt-4 space-y-2 text-[13px] font-semibold text-ink-soft">
            {["گزارش استاندارد و قابل مقایسه در همه بازارها", "آموزش هم‌زمان با ابزار (بلاگ، راهنما، هشدارها)", "قیمت‌گذاری منصفانه با پلن رایگان واقعی"].map((t) => (
              <li key={t} className="flex items-start gap-2">
                <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-mint-500" />
                {t}
              </li>
            ))}
          </ul>
        </article>
        <article className="rounded-2xl border border-line bg-paper p-6 shadow-card">
          <h2 className="flex items-center gap-2 text-xl font-black text-ink">
            <ShieldCheckIcon className="h-5 w-5 text-mint-700" />
            چه چیزی نیستیم؟
          </h2>
          <p className="mt-3 text-sm leading-8 text-muted">
            سیگنالو مشاور سرمایه‌گذاری نیست و سود تضمینی نمی‌دهد. ما سیگنال
            می‌دهیم ولی تصمیم نهایی با شماست؛ همیشه با مدیریت سرمایه و حد ضرر
            معامله کنید. اعداد نمایشی در سایت جنبه آموزشی دارند و نباید مبنای
            معامله واقعی قرار گیرند.
          </p>
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] leading-7 text-amber-900">
            سلب مسئولیت: محتوای سیگنالو آموزشی و تحلیلی است، نه توصیه مالی. مسئولیت معاملات با کاربر است.
          </div>
        </article>
      </section>

      <section aria-labelledby="about-values" className="mt-10 space-y-5">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="h-6 w-1 rounded-full bg-mint-500" />
          <h2 id="about-values" className="section-heading text-2xl">ارزش‌های ما</h2>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {values.map((v) => (
            <article key={v.title} className="rounded-2xl border border-line bg-paper p-6 shadow-card">
              <h3 className="text-base font-black text-ink">{v.title}</h3>
              <p className="mt-2 text-[13px] leading-8 text-muted">{v.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="about-timeline" className="mt-10 space-y-5">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="h-6 w-1 rounded-full bg-mint-500" />
          <h2 id="about-timeline" className="section-heading text-2xl">مسیر محصول</h2>
        </div>
        <ol className="relative space-y-4 border-s-2 border-line ps-5">
          {timeline.map((s) => (
            <li key={s.t} className="relative rounded-2xl border border-line bg-paper p-5 shadow-card">
              <span aria-hidden="true" className="absolute -start-[1.7rem] top-5 h-3 w-3 rounded-full border-2 border-paper bg-mint-500 shadow" />
              <h3 className="text-sm font-black text-ink">{s.t}</h3>
              <p className="mt-1.5 text-[13px] leading-7 text-muted">{s.d}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="about-team" className="mt-10 rounded-[2rem] border border-line bg-paper p-6 shadow-card sm:p-8">
        <h2 id="about-team" className="section-heading text-2xl">تیم (به‌زودی)</h2>
        <p className="mt-2 max-w-3xl text-sm leading-8 text-muted">
          معرفی کامل اعضای تیم، راه‌های ارتباطی رسمی و فرصت‌های همکاری به‌زودی در همین صفحه منتشر می‌شود. فعلاً از طریق صفحه تماس یا ایمیل پشتیبانی با ما در ارتباط باشید.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {[
            { r: "محصول و تحلیل", d: "طراحی موتور، معیارها و تجربه گزارش" },
            { r: "مهندسی", d: "زیرساخت صف، API و وب‌اپ" },
            { r: "محتوا و آموزش", d: "بلاگ، راهنماها و تحلیل‌های آموزشی" },
          ].map((c) => (
            <div key={c.r} className="rounded-2xl border border-dashed border-line-strong bg-canvas/50 p-4">
              <p className="text-sm font-black text-ink">{c.r}</p>
              <p className="mt-1 text-xs leading-6 text-muted">{c.d}</p>
            </div>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link href="/contact" className="btn-secondary">تماس با تیم</Link>
          <Link href="/blog" className="btn-secondary">خواندن بلاگ</Link>
        </div>
      </section>

      <section aria-labelledby="about-cta" className="mt-8 rounded-[2rem] border border-mint-200 bg-mint-50 p-6 text-center shadow-card sm:p-10">
        <h2 id="about-cta" className="mx-auto max-w-xl text-2xl font-black leading-snug text-ink">
          دوست دارید خودتان قضاوت کنید؟
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-8 text-muted">
          بهترین راه شناخت سیگنالو، ساخت یک گزارش واقعی است. رایگان شروع کنید و اگر دوست داشتید، نظرتان را با ما در میان بگذارید.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <Link href="/register" className="btn-primary">
            ساخت حساب رایگان
            <ArrowLeftIcon className="h-4 w-4" />
          </Link>
          <Link href="/features" className="btn-secondary">دیدن قابلیت‌ها</Link>
        </div>
      </section>
    </>
  );
}
