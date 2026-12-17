import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeftIcon,
  ChartIcon,
  CheckIcon,
  ClockIcon,
  LayersIcon,
  LockIcon,
  ShieldCheckIcon,
  SparkIcon,
  TrendUpIcon,
} from "@/components/ui/icons";

export const metadata: Metadata = {
  title: "قابلیت‌های سیگنالو — تحلیل چندلایه، مدل‌های ML/DL و مدیریت ریسک",
  description:
    "همه قابلیت‌های سیگنالو: تحلیل تکنیکال و بنیادی، الگوهای کندلی، اندیکاتورها، مدل‌های یادگیری ماشین و عمیق با گیت کیفیت، سیگنال خرید/فروش، سطوح ورود و خروج، نمودار تعاملی و استراتژی‌های آماده.",
  keywords: [
    "قابلیت‌های سیگنالو",
    "تحلیل تکنیکال",
    "تحلیل بنیادی",
    "الگوی کندلی",
    "اندیکاتور RSI MACD",
    "مدل یادگیری ماشین",
    "سیگنال ارز دیجیتال",
    "مدیریت ریسک",
  ],
  alternates: { canonical: "/features" },
  openGraph: {
    type: "website",
    locale: "fa_IR",
    url: "/features",
    siteName: "سیگنالو",
    title: "قابلیت‌های سیگنالو",
    description:
      "شش لایه تحلیل + مدل‌های ML/DL + سیگنال و مدیریت ریسک + نمودار تعاملی.",
  },
  robots: { index: true, follow: true },
};

const layers = [
  {
    title: "تحلیل تکنیکال",
    body: "میانگین‌های متحرک (EMA 12/26)، RSI، MACD، باندهای بولینگر، VWAP، حجم، حمایت/مقاومت و پیوت. همه مقادیر با عدد دقیق در گزارش می‌آیند، نه فقط یک فلش سبز و قرمز. مثلاً می‌بینید RSI روی ۶۲ است، MACD کراس صعودی داده و قیمت بالای VWAP تثبیت شده است.",
    points: ["EMA، RSI، MACD، بولینگر و VWAP", "حمایت/مقاومت و پیوت خودکار", "واگرایی و کراس‌ها"],
  },
  {
    title: "تحلیل بنیادی و خبری",
    body: "موتور وضعیت داده خبری را شفاف اعلام می‌کند. اگر خبر در دسترس نباشد، هشدار «تحلیل بدون خبر انجام شد» می‌بینید؛ اگر خبر باشد، اثر آن در جهت و اطمینان لحاظ می‌شود. هیچ‌وقت با داده خیالی تصمیم نمی‌گیرید.",
    points: ["اعلام شفاف وضعیت داده خبری", "اثر خبر در جهت و اطمینان", "هشدار فارسی قابل فهم"],
  },
  {
    title: "الگوهای کندلی",
    body: "الگوهای بازگشتی (چکش، ستاره صبحگاهی، انگالفینگ) و ادامه‌دهنده (پرچم، مثلث) به‌صورت خودکار شناسایی می‌شوند و روی نمودار با ناحیه مشخص می‌شوند. برای هر الگو، قدرت و تایم‌فریم هم ذکر می‌شود.",
    points: ["شناسایی خودکار الگوها", "نمایش روی نمودار", "قدرت و تایم‌فریم هر الگو"],
  },
  {
    title: "اندیکاتورها و سطوح",
    body: "باندهای بولینگر، فیبوناچی، Order Block و کانال حرکت روی نمودار لایه‌بندی می‌شوند و می‌توانید هر لایه را روشن/خاموش کنید. سطوح ورود، حد ضرر و اهداف سود هم روی همان نمودار می‌نشینند.",
    points: ["فیبوناچی، Order Block و کانال", "لایه‌های قابل تنظیم نمودار", "سطوح معامله روی چارت"],
  },
  {
    title: "مدل‌های ML و DL",
    body: "هر پیش‌بینی از چند مدل عبور می‌کند. هر مدل با R²، MAE، RMSE و دقت جهت سنجیده می‌شود و فقط مدل‌های قبول‌شده در ترکیب نهایی اثر می‌گذارند. جدول مدل‌ها نشان می‌دهد کدام مدل قبول شد، کدام رد شد و چرا.",
    points: ["معیارهای R²، MAE، RMSE و دقت جهت", "گیت کیفیت و سیاست ترکیب", "جدول شفاف مدل‌ها"],
  },
  {
    title: "استراتژی‌های آماده",
    body: "اگر حوصله تنظیم دستی ندارید، حالت استراتژی را فعال کنید و فقط یک استراتژی (مثل Technical View) انتخاب کنید. تایم‌فریم مجاز به‌صورت خودکار قفل می‌شود، ستاپ و سفارش‌های ورود نمایش داده می‌شود و هشدارهای استراتژی جدا از هشدارهای موتور می‌آیند.",
    points: ["انتخاب تکی استراتژی", "قفل خودکار تایم‌فریم", "ستاپ، سفارش و هشدار جدا"],
  },
];

const signals = [
  { k: "جهت", v: "لانگ / شورت / بدون ورود — با درصد اطمینان" },
  { k: "ورود", v: "قیمت ورود پیشنهادی + سفارش‌های ورود استراتژی" },
  { k: "حد ضرر", v: "همیشه مشخص؛ بدون حد ضرر سیگنالی صادر نمی‌شود" },
  { k: "اهداف سود", v: "چند پله‌ای (TP1، TP2، ...) با ریسک‌به‌ریوارد" },
  { k: "اهرم", v: "اهرم پیشنهادی و اعمال‌شده + ریسک هر واحد" },
  { k: "سطح ریسک", v: "کم / متوسط / زیاد + یادداشت‌های ریسک" },
];

const chartLayers = [
  "کندل‌ها + EMA12/26 + VWAP",
  "باندهای بولینگر + حجم + RSI/MACD",
  "سطوح ورود، حد ضرر و اهداف سود",
  "نواحی Order Block، کانال و فیبوناچی",
  "الگوهای کندلی شناسایی‌شده",
  "لایه پیش‌بینی مدل و لایه استراتژی",
];

const faqs = [
  {
    q: "تفاوت حالت پیش‌بینی هوشمند و حالت استراتژی چیست؟",
    a: "در حالت پیش‌بینی هوشمند خودتان تحلیل‌ها (تکنیکال، بنیادی، کندل، اندیکاتور)، روش (ML/DL)، تایم‌فریم و تعداد کندل را می‌چینید. در حالت استراتژی فقط یک استراتژی آماده انتخاب می‌کنید و بقیه (مثل تایم‌فریم) خودکار قفل می‌شود؛ خروجی شامل ستاپ، جهت، سفارش‌های ورود و هشدارهای استراتژی است.",
  },
  {
    q: "گیت کیفیت مدل‌ها چگونه کار می‌کند؟",
    a: "هر مدل باید از آستانه‌های R²، خطا و دقت جهت عبور کند تا «قبول» شود. خلاصه «X از Y مدل استفاده شد» بالای جدول می‌آید و سیاست ترکیب مشخص می‌کند. مدل‌های ردشده هم در جدول می‌مانند تا بدانید چرا کنار گذاشته شدند.",
  },
  {
    q: "اگر داده خبری نباشد چه اتفاقی می‌افتد؟",
    a: "موتور هشدار «داده خبری در دسترس نبود؛ تحلیل بدون خبر انجام شد» را ثبت می‌کند و اطمینان را محافظه‌کارانه‌تر می‌کند. این شفافیت باعث می‌شود در بازارهای خبری (مثل فارکس) با احتیاط بیشتری عمل کنید.",
  },
  {
    q: "آیا می‌توانم خروجی را برای تحلیل خودم استفاده کنم؟",
    a: "بله. هر گزارش یک بخش «داده خام JSON» دارد که می‌توانید کپی یا دانلود کنید و در ابزار خودتان پردازش کنید.",
  },
];

function JsonLd() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: "قابلیت‌های سیگنالو",
          itemListElement: layers.map((l, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: l.title,
            description: l.body,
          })),
        }),
      }}
    />
  );
}

export default function FeaturesPage() {
  return (
    <>
      <JsonLd />
      {/* HERO */}
      <section aria-labelledby="features-hero" className="relative overflow-hidden rounded-panel border border-line bg-paper p-6 shadow-card sm:p-8 lg:p-10">
        <div className="relative max-w-3xl">
          <p className="eyebrow">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-mint-500" />
            قابلیت‌ها — هر آنچه موتور انجام می‌دهد
          </p>
          <h1 id="features-hero" className="mt-3 text-3xl font-black leading-[1.4] tracking-tight text-ink sm:text-4xl">
            شش لایه تحلیل، یک گزارش شفاف
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-8 text-muted sm:text-subtitle sm:leading-9">
            سیگنالو برای هر پیش‌بینی، تکنیکال، بنیادی، کندل، اندیکاتور و مدل‌های
            ML/DL را کنار هم می‌گذارد، کیفیت هر مدل را می‌سنجد و فقط خروجی
            قابل دفاع تحویل می‌دهد: سیگنال جهت‌دار با اطمینان، سطوح دقیق و
            مدیریت ریسک کامل. در ادامه هر لایه را با جزئیات می‌بینید.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link href="/register" className="btn-primary">
              امتحان رایگان
              <ArrowLeftIcon className="h-4 w-4" />
            </Link>
            <Link href="/pricing" className="btn-secondary">
              مقایسه پلن‌ها
            </Link>
          </div>
        </div>
      </section>

      {/* LAYERS */}
      <section aria-labelledby="features-layers" className="mt-10 space-y-5">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="h-6 w-1 rounded-full bg-mint-500" />
          <h2 id="features-layers" className="section-heading text-2xl">لایه‌های تحلیل</h2>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {layers.map((l, i) => (
            <article key={l.title} className="rounded-2xl border border-line bg-paper p-6 shadow-card">
              <div className="flex items-center gap-3">
                <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl bg-mint-100 text-mint-800">
                  {i % 3 === 0 ? <ChartIcon className="h-5 w-5" /> : i % 3 === 1 ? <LayersIcon className="h-5 w-5" /> : <SparkIcon className="h-5 w-5" />}
                </span>
                <h3 className="text-lg font-black text-ink">{l.title}</h3>
              </div>
              <p className="mt-3 text-body leading-8 text-muted">{l.body}</p>
              <ul className="mt-3 space-y-1.5">
                {l.points.map((p) => (
                  <li key={p} className="flex items-center gap-2 text-body font-semibold text-ink-soft">
                    <CheckIcon className="h-4 w-4 shrink-0 text-mint-600" />
                    {p}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      {/* SIGNAL CARD */}
      <section aria-labelledby="features-signal" className="mt-10">
        <div className="grid gap-4 rounded-panel border border-ink/10 bg-ink p-6 text-paper sm:p-8 lg:grid-cols-2">
          <div>
            <p className="inline-flex items-center gap-2 text-caption font-bold tracking-[0.16em] text-mint-300">
              <TrendUpIcon className="h-4 w-4" />
              خروجی نهایی
            </p>
            <h2 id="features-signal" className="mt-2 text-2xl font-black leading-snug">
              هر گزارش شامل این شش بخش است
            </h2>
            <p className="mt-2 text-sm leading-8 text-paper/70">
              فرقی نمی‌کند کریپتو باشد یا فارکس؛ ساختار گزارش همیشه ثابت است تا
              مقایسه و تصمیم‌گیری آسان شود. اگر شرایط برای ورود مناسب نباشد،
              موتور صریح می‌گوید «بدون ورود» و دلیلش را در هشدارها می‌نویسد.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/register" className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-mint-400 px-5 py-3 text-sm font-bold text-ink hover:bg-mint-300">
                ساخت گزارش نمونه
              </Link>
              <Link href="/blog" className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-paper/20 px-4 py-2.5 text-sm font-semibold text-paper hover:bg-paper/10">
                آموزش خواندن گزارش
              </Link>
            </div>
          </div>
          <dl className="space-y-2.5">
            {signals.map((s) => (
              <div key={s.k} className="flex items-start justify-between gap-3 rounded-xl bg-paper/[0.06] px-4 py-3">
                <dt className="shrink-0 text-sm font-black text-mint-300">{s.k}</dt>
                <dd className="text-left text-body leading-7 text-paper/75">{s.v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* CHART */}
      <section aria-labelledby="features-chart" className="mt-10 space-y-4">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="h-6 w-1 rounded-full bg-mint-500" />
          <h2 id="features-chart" className="section-heading text-2xl">نمودار تعاملی چندلایه</h2>
        </div>
        <p className="max-w-3xl text-sm leading-8 text-muted">
          نمودار فقط کندل نیست؛ یک ابزار تصمیم است. می‌توانید هر لایه را جدا
          روشن/خاموش کنید، بین کندل، خطی و ناحیه‌ای جابه‌جا شوید و با زوم،
          دقیقاً همان نقطه ورود و حد ضرر را ببینید که در کارت سیگنال آمده است.
        </p>
        <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {chartLayers.map((c) => (
            <li key={c} className="flex items-center gap-2 rounded-2xl border border-line bg-paper px-4 py-3 text-body font-semibold text-ink-soft shadow-card">
              <ChartIcon className="h-4 w-4 shrink-0 text-mint-700" />
              {c}
            </li>
          ))}
        </ul>
      </section>

      {/* TRUST */}
      <section aria-labelledby="features-trust" className="mt-10 grid gap-4 rounded-panel border border-line bg-paper p-6 shadow-card sm:p-8 lg:grid-cols-3">
        <div className="flex items-start gap-3">
          <ShieldCheckIcon className="h-6 w-6 shrink-0 text-mint-700" />
          <div>
            <h3 className="text-base font-black text-ink">شفافیت کامل</h3>
            <p className="mt-1 text-body leading-7 text-muted">مدل ردشده پنهان نمی‌شود؛ با دلیل در جدول می‌ماند. هشدارها فارسی و قابل فهم‌اند.</p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <LockIcon className="h-6 w-6 shrink-0 text-mint-700" />
          <div>
            <h3 className="text-base font-black text-ink">امنیت و حریم خصوصی</h3>
            <p className="mt-1 text-body leading-7 text-muted">ورود امن، نشست‌های قابل مدیریت، کلید API با قابلیت ابطال و ایمیل تأییدشده.</p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <ClockIcon className="h-6 w-6 shrink-0 text-mint-700" />
          <div>
            <h3 className="text-base font-black text-ink">سرعت و صف ابری</h3>
            <p className="mt-1 text-body leading-7 text-muted">بدون نصب؛ گزارش در چند ثانیه، با پیگیری زنده وضعیت (در صف / در حال اجرا / انجام شد).</p>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section aria-labelledby="features-faq" className="mt-10 space-y-3">
        <h2 id="features-faq" className="section-heading text-2xl">سؤال‌های فنی پرتکرار</h2>
        {faqs.map((f) => (
          <details key={f.q} className="group rounded-2xl border border-line bg-paper px-5 py-4 shadow-card">
            <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm font-black text-ink [&::-webkit-details-marker]:hidden">
              <span className="flex w-full items-center justify-between gap-3">
                {f.q}
                <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line text-muted group-open:rotate-45 group-open:border-mint-500 group-open:text-mint-700">+</span>
              </span>
            </summary>
            <p className="mt-2 text-body leading-7 text-muted">{f.a}</p>
          </details>
        ))}
      </section>

      {/* CTA */}
      <section aria-labelledby="features-cta" className="mt-8 rounded-panel border border-mint-200 bg-mint-50 p-6 text-center shadow-card sm:p-10">
        <h2 id="features-cta" className="mx-auto max-w-xl text-2xl font-black leading-snug text-ink">
          همه این‌ها را با پلن رایگان تست کنید
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-8 text-muted">
          ۲۰ پیش‌بینی ماهانه، بدون کارت بانکی. اگر برای تیم یا حجم بالا نیاز دارید، پلن حرفه‌ای با ۵۰۰ پیش‌بینی در دسترس است.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <Link href="/register" className="btn-primary">
            شروع رایگان
            <ArrowLeftIcon className="h-4 w-4" />
          </Link>
          <Link href="/pricing" className="btn-secondary">دیدن قیمت‌ها</Link>
        </div>
      </section>
    </>
  );
}
