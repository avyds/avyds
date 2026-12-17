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
import { chartTokens } from "@/lib/chart-tokens";

export const metadata: Metadata = {
  title: "سیگنالو — پیش‌بینی هوشمند بازار با تحلیل چندلایه و مدل‌های ML/DL",
  description:
    "سیگنالو تحلیل تکنیکال، بنیادی، الگوهای کندلی و اندیکاتورها را با مدل‌های یادگیری ماشین و یادگیری عمیق ترکیب می‌کند؛ سیگنال خرید/فروش، سطوح ورود و خروج، حد ضرر و مدیریت ریسک برای کریپتو، فارکس و سهام.",
  keywords: [
    "پیش‌بینی بازار",
    "تحلیل تکنیکال",
    "تحلیل بنیادی",
    "سیگنال خرید و فروش",
    "یادگیری ماشین در بورس",
    "پیش‌بینی قیمت ارز دیجیتال",
    "مدیریت ریسک",
    "سیگنالو",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "fa_IR",
    url: "/",
    siteName: "سیگنالو",
    title: "سیگنالو — بازار را شفاف‌تر ببینید",
    description:
      "ترکیب تحلیل تکنیکال، بنیادی و مدل‌های ML/DL در یک اجرا؛ سیگنال، سطوح کلیدی و مدیریت ریسک.",
  },
  twitter: {
    card: "summary_large_image",
    title: "سیگنالو — پیش‌بینی هوشمند بازار",
    description:
      "تحلیل چندلایه بازار + مدل‌های یادگیری ماشین + سطوح ورود/خروج و مدیریت ریسک.",
  },
  robots: { index: true, follow: true },
};

const stats = [
  { value: "۴ بازار", label: "کریپتو، فارکس، سهام و استراتژی‌های آماده" },
  { value: "۴+ مدل", label: "تکنیکال، بنیادی، کندل و اندیکاتور در هر اجرا" },
  { value: "ML + DL", label: "یادگیری ماشین و یادگیری عمیق با گیت کیفیت" },
  { value: "۲۴/۷", label: "صف پردازش ابری، بدون نیاز به نصب" },
];

const features = [
  {
    title: "تحلیل تکنیکال چندلایه",
    body: "میانگین‌های متحرک، RSI، MACD، بولینگر، VWAP و سطوح حمایت/مقاومت و پیوت به‌صورت خودکار محاسبه می‌شوند؛ خروجی نهایی فقط یک عدد نیست، یک گزارش کامل است.",
  },
  {
    title: "تحلیل بنیادی و خبری",
    body: "وقتی داده خبری در دسترس نباشد، موتور شفاف اعلام می‌کند که تحلیل بدون خبر انجام شده است؛ هیچ‌وقت با داده خیالی تصمیم نمی‌گیرید.",
  },
  {
    title: "الگوهای کندلی و اندیکاتورها",
    body: "الگوهای بازگشتی و ادامه‌دهنده، واگرایی‌ها و کراس‌ها به‌همراه ناحیه‌های کلیدی (Order Block، کانال و فیبوناچی) روی نمودار مشخص می‌شوند.",
  },
  {
    title: "مدل‌های ML و DL با گیت کیفیت",
    body: "هر مدل با معیارهای R²، MAE، RMSE و دقت جهت ارزیابی می‌شود؛ فقط مدل‌های قبول‌شده در ترکیب نهایی اثر می‌گذارند.",
  },
  {
    title: "سیگنال + مدیریت ریسک",
    body: "جهت (لانگ/شورت/بدون ورود)، اطمینان، ریسک‌به‌ریوارد، قیمت ورود، حد ضرر، اهداف سود و اهرم پیشنهادی در یک کارت خلاصه می‌شوند.",
  },
  {
    title: "استراتژی‌های آماده",
    body: "اگر نمی‌خواهید پارامتر بچینید، یک استراتژی آماده (مثل Technical View) انتخاب کنید؛ تایم‌فریم و ستاپ به‌صورت خودکار قفل و اجرا می‌شود.",
  },
];

const steps = [
  {
    no: "۱",
    title: "بازار و نماد را انتخاب کنید",
    body: "کریپتو (مثل BTCUSDT)، فارکس یا سهام؛ تایم‌فریم از ۱۵ دقیقه تا روزانه و تعداد کندل تا سقف پلن شما.",
  },
  {
    no: "۲",
    title: "تحلیل‌ها و روش را بچینید",
    body: "تکنیکال، بنیادی، کندل و اندیکاتور + روش ML یا DL؛ یا حالت استراتژی را فعال کنید و فقط استراتژی را انتخاب کنید.",
  },
  {
    no: "۳",
    title: "گزارش را در چند ثانیه بگیرید",
    body: "نمودار تعاملی، سیگنال، سطوح، جدول مدل‌ها، هشدارها و JSON خام؛ همه‌چیز قابل اشتراک و بازبینی است.",
  },
];

const markets = [
  {
    title: "کریپتو",
    sample: "BTCUSDT ،ETHUSDT ،SOLUSDT",
    body: "نوسان بالا، نقدشوندگی عمیق؛ بهترین زمین برای ترکیب تکنیکال + ML. داده کندلی زنده و بدون تاخیر.",
  },
  {
    title: "فارکس",
    sample: "EURUSD ،GBPUSD ،XAUUSD",
    body: "جفت‌ارزهای اصلی و طلا؛ تحلیل بنیادی (اخبار) در کنار تکنیکال، جهت و اهرم را دقیق‌تر می‌کند.",
  },
  {
    title: "سهام",
    sample: "نمادهای بورسی و فرابورسی",
    body: "برای سهام داخلی و خارجی؛ سطوح حمایت/مقاومت بلندمدت و مدیریت ریسک محافظه‌کارانه.",
  },
];

const faqs = [
  {
    q: "سیگنالو دقیقاً چه چیزی تحویل می‌دهد؟",
    a: "یک گزارش کامل: قیمت فعلی و هدف، سیگنال لانگ/شورت/بدون ورود با درصد اطمینان، ورود، حد ضرر، اهداف سود، اهرم پیشنهادی، سطوح کلیدی، جدول مدل‌ها با معیارها، هشدارها و نمودار تعاملی.",
  },
  {
    q: "آیا برای استفاده باید تریدر حرفه‌ای باشم؟",
    a: "نه. حالت استراتژی برای مبتدی‌هاست (فقط یک استراتژی انتخاب می‌کنید) و حالت پیش‌بینی هوشمند برای حرفه‌ای‌ها که می‌خواهند تحلیل و روش را دستی بچینند.",
  },
  {
    q: "پلن رایگان چه محدودیتی دارد؟",
    a: "پلن رایگان ۲۰ پیش‌بینی در ماه، ۵ پیش‌بینی در روز، حداکثر ۱۰۰۰ کندل و ۲ اجرای هم‌زمان دارد؛ برای شروع و آشنایی کافی است. پلن حرفه‌ای ۵۰۰ پیش‌بینی ماهانه، ۵۰ روزانه، ۵۰۰۰ کندل و ۵ اجرای هم‌زمان با قیمت ۱۹۰ هزار تومان در ماه ارائه می‌شود.",
  },
  {
    q: "اگر پرداخت ناموفق باشد چه می‌شود؟",
    a: "پلن فعلی شما هیچ تغییری نمی‌کند. اگر مبلغی کسر شده باشد، با شماره پیگیری زرین‌پال با پشتیبانی در تماس باشید تا بررسی شود.",
  },
];

function JsonLd() {
  const data = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "سیگنالو",
    alternateName: "Signalo",
    applicationCategory: "FinanceApplication",
    operatingSystem: "Web",
    offers: [
      {
        "@type": "Offer",
        name: "پلن رایگان",
        price: "0",
        priceCurrency: "IRT",
      },
      {
        "@type": "Offer",
        name: "پلن حرفه‌ای",
        price: "190000",
        priceCurrency: "IRT",
      },
    ],
    featureList:
      "تحلیل تکنیکال، تحلیل بنیادی، الگوهای کندلی، اندیکاتورها، مدل‌های ML/DL، سیگنال خرید و فروش، مدیریت ریسک",
  };
  return (
    <script type="application/ld+json">{JSON.stringify(data)}</script>
  );
}

export default function LandingPage() {
  return (
    <>
      <JsonLd />
      {/* HERO */}
      <section
        aria-labelledby="landing-hero"
        className="relative overflow-hidden rounded-panel border border-line bg-paper p-6 shadow-card sm:p-8 lg:p-12"
      >
        {/* Decorative ornament: physical left/right offsets are intentional (visual composition, not layout). */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 hidden w-1/2 lg:block"
        >
          <div className="absolute left-8 top-1/2 h-72 w-72 -translate-y-1/2 rounded-full bg-mint-200/80" />
          <div className="absolute left-28 top-1/2 h-52 w-52 -translate-y-1/2 rounded-full border border-ink/10" />
          <svg
            viewBox="0 0 320 170"
            fill="none"
            className="absolute left-12 top-1/2 h-48 w-96 -translate-y-1/2"
          >
            <path d="M8 20v132M8 152h300" stroke={chartTokens.brand.ink} strokeOpacity="0.12" />
            <path
              d="M64 20v132M128 20v132M192 20v132M256 20v132"
              stroke={chartTokens.brand.ink}
              strokeOpacity="0.06"
            />
            <path
              d="M40 124v-22M58 116v-30M76 120v-18M94 100v-28M112 108v-24M130 88v-24M148 96v-20M166 76v-26M184 84v-18M202 62v-26M220 70v-20M238 48v-26M256 56v-18M274 34v-24"
              stroke={chartTokens.brand.ink}
              strokeWidth="7"
              strokeLinecap="round"
            />
            <path
              d="M52 112v-14M70 104v-16M88 108v-12M106 88v-14M124 96v-12M142 76v-14M160 84v-12M178 64v-14M196 72v-12M214 50v-14M232 58v-12M250 36v-14M268 44v-12"
              stroke={chartTokens.brand.mint400}
              strokeWidth="4"
              strokeLinecap="round"
            />
            <path
              d="M18 128c30 4 46-14 74-10 26 4 38 20 66 8 30-13 42-40 76-36 24 3 38 16 68 4"
              stroke={chartTokens.brand.mint500}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <circle cx="302" cy="94" r="4" fill={chartTokens.brand.mint500} />
          </svg>
        </div>

        <div className="relative max-w-2xl">
          <p className="eyebrow">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-mint-500" />
            Signalo Intelligence — نسخه وب
          </p>
          <h1
            id="landing-hero"
            className="mt-3 text-3xl font-black leading-[1.4] tracking-tight text-ink sm:text-4xl lg:text-hero lg:leading-[1.35]"
          >
            بازار را شفاف‌تر ببینید؛
            <span className="text-mint-700"> پیش‌بینی هوشمند</span> با تحلیل
            چندلایه و ML
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-8 text-muted sm:text-subtitle sm:leading-9">
            سیگنالو تحلیل تکنیکال، بنیادی، الگوهای کندلی و اندیکاتورها را با
            مدل‌های یادگیری ماشین و یادگیری عمیق ترکیب می‌کند و در یک گزارش
            واحد تحویل می‌دهد: سیگنال خرید/فروش، سطوح ورود و خروج، حد ضرر،
            اهداف سود و مدیریت ریسک — برای کریپتو، فارکس و سهام.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link href="/register" className="btn-primary">
              شروع رایگان
              <ArrowLeftIcon className="h-4 w-4" />
            </Link>
            <Link href="/features" className="btn-secondary">
              مشاهده قابلیت‌ها
            </Link>
            <Link
              href="/pricing"
              className="inline-flex min-h-11 items-center gap-1.5 px-2 py-2 text-sm font-bold text-mint-800 hover:text-ink hover:underline"
            >
              مقایسه پلن‌ها
            </Link>
          </div>
          <dl className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {stats.map((s) => (
              <div
                key={s.value}
                className="rounded-2xl border border-line bg-canvas/60 px-3 py-3"
              >
                <dt className="text-lg font-black text-ink" dir="ltr">
                  {s.value}
                </dt>
                <dd className="mt-1 text-caption leading-5 text-muted">{s.label}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* TRUST STRIP */}
      <section aria-label="بازارهای پشتیبانی‌شده" className="mt-6">
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-paper px-4 py-3 shadow-card">
          <span className="inline-flex items-center gap-2 text-xs font-bold text-ink">
            <ShieldCheckIcon className="h-4 w-4 text-mint-700" />
            بدون نیاز به نصب — مستقیم در مرورگر
          </span>
          <span aria-hidden="true" className="ms-auto hidden text-line-strong sm:inline">{"///"}</span>
          <div className="flex flex-wrap items-center gap-2 text-caption font-semibold text-muted">
            {["BTCUSDT", "ETHUSDT", "EURUSD", "XAUUSD", "بورس تهران"].map((m) => (
              <span
                key={m}
                dir="ltr"
                className="rounded-full border border-line bg-canvas/70 px-2.5 py-1"
              >
                {m}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* FEATURES */}
      <section aria-labelledby="landing-features" className="mt-12 space-y-6">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="h-6 w-1 rounded-full bg-mint-500" />
          <div>
            <p className="eyebrow">چرا سیگنالو؟</p>
            <h2 id="landing-features" className="section-heading mt-1 text-2xl sm:text-3xl">
              یک موتور، شش لایه تحلیل
            </h2>
          </div>
          <span aria-hidden="true" className="ms-auto text-2xl font-black italic text-line-strong">01</span>
        </div>
        <p className="max-w-3xl text-sm leading-8 text-muted">
          خیلی از ابزارها فقط یک اندیکاتور نشان می‌دهند. سیگنالو هر پیش‌بینی را
          از شش مسیر مستقل عبور می‌دهد و فقط وقتی همه لایه‌ها هم‌جهت باشند،
          سیگنال با اطمینان بالا صادر می‌شود؛ در غیر این صورت صریح می‌گوید
          «بدون ورود».
        </p>
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <li
              key={f.title}
              className="rounded-2xl border border-line bg-paper p-5 shadow-card transition-colors hover:border-mint-300"
            >
              <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl bg-mint-100 text-mint-800">
                <SparkIcon className="h-5 w-5" />
              </span>
              <h3 className="mt-3 text-base font-black text-ink">{f.title}</h3>
              <p className="mt-2 text-body leading-7 text-muted">{f.body}</p>
            </li>
          ))}
        </ul>
        <div>
          <Link href="/features" className="link-quiet inline-flex min-h-11 items-center gap-1.5 text-sm">
            همه قابلیت‌ها را با جزئیات ببینید
            <ArrowLeftIcon className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section aria-labelledby="landing-how" className="mt-12 space-y-6">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="h-6 w-1 rounded-full bg-mint-500" />
          <div>
            <p className="eyebrow">طرز کار</p>
            <h2 id="landing-how" className="section-heading mt-1 text-2xl sm:text-3xl">
              در سه قدم به گزارش برسید
            </h2>
          </div>
          <span aria-hidden="true" className="ms-auto text-2xl font-black italic text-line-strong">02</span>
        </div>
        <ol className="grid gap-4 md:grid-cols-3">
          {steps.map((s) => (
            <li key={s.no} className="relative rounded-2xl border border-line bg-paper p-5 shadow-card">
              <span aria-hidden="true" className="text-3xl font-black text-mint-200">{s.no}</span>
              <h3 className="mt-2 text-base font-black text-ink">{s.title}</h3>
              <p className="mt-2 text-body leading-7 text-muted">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* MARKETS */}
      <section aria-labelledby="landing-markets" className="mt-12 space-y-6">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="h-6 w-1 rounded-full bg-mint-500" />
          <div>
            <p className="eyebrow">پوشش بازار</p>
            <h2 id="landing-markets" className="section-heading mt-1 text-2xl sm:text-3xl">
              برای هر بازاری که ترید می‌کنید
            </h2>
          </div>
          <span aria-hidden="true" className="ms-auto text-2xl font-black italic text-line-strong">03</span>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {markets.map((m) => (
            <article key={m.title} className="rounded-2xl border border-line bg-paper p-5 shadow-card">
              <div className="flex items-center gap-2">
                <TrendUpIcon className="h-5 w-5 text-mint-700" />
                <h3 className="text-base font-black text-ink">{m.title}</h3>
              </div>
              <p dir="ltr" className="mt-2 text-start text-caption font-bold tracking-wide text-muted">{m.sample}</p>
              <p className="mt-2 text-body leading-7 text-muted">{m.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* RISK / TRUST */}
      <section aria-labelledby="landing-risk" className="mt-12">
        <div className="grid gap-4 rounded-panel border border-ink/10 bg-ink p-6 text-paper shadow-card sm:p-8 lg:grid-cols-2 lg:p-10">
          <div>
            <p className="inline-flex items-center gap-2 text-caption font-bold tracking-[0.16em] text-mint-300">
              <LockIcon className="h-4 w-4" />
              شفافیت و مدیریت ریسک
            </p>
            <h2 id="landing-risk" className="mt-2 text-2xl font-black leading-snug sm:text-3xl">
              هیچ سیگنالی بدون حد ضرر نیست
            </h2>
            <p className="mt-3 text-sm leading-8 text-paper/70">
              هر گزارش شامل سطح ریسک (کم/متوسط/زیاد)، ریسک هر واحد، هشدارهای
              موتور (مثل قطعی داده خبری یا خطای مدل) و سیاست گیت کیفیت است.
              اگر مدلی رد شود، در جدول مدل‌ها می‌بینید چرا — نه یک جعبه سیاه.
            </p>
            <ul className="mt-4 space-y-2 text-sm text-paper/80">
              {["حد ضرر و اهداف سود شفاف", "اهرم پیشنهادی و اعمال‌شده", "هشدارهای فارسی قابل فهم", "JSON خام برای بازبینی"].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <CheckIcon className="h-4 w-4 shrink-0 text-mint-300" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl border border-paper/10 bg-paper/[0.04] p-5">
            <div className="flex items-center gap-2 text-xs text-paper/60">
              <ClockIcon className="h-4 w-4" />
              نمونه خلاصه سیگنال
            </div>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between rounded-xl bg-paper/[0.06] px-3 py-2.5">
                <dt className="text-paper/60">سیگنال</dt>
                <dd className="font-black text-mint-300">لانگ — اطمینان ۷۸٪</dd>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-paper/[0.06] px-3 py-2.5">
                <dt className="text-paper/60">ورود / حد ضرر</dt>
                <dd dir="ltr" className="font-mono text-body">67,400 / 65,900</dd>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-paper/[0.06] px-3 py-2.5">
                <dt className="text-paper/60">اهداف سود</dt>
                <dd dir="ltr" className="font-mono text-body">69,200 → 71,500</dd>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-paper/[0.06] px-3 py-2.5">
                <dt className="text-paper/60">ریسک به ریوارد</dt>
                <dd dir="ltr" className="font-mono text-body">1 : 2.4</dd>
              </div>
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/register" className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-mint-400 px-5 py-3 text-sm font-bold text-ink hover:bg-mint-300">
                ساخت اولین پیش‌بینی
              </Link>
              <Link href="/pricing" className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-paper/20 px-4 py-2.5 text-sm font-semibold text-paper hover:bg-paper/10">
                دیدن پلن‌ها
              </Link>
            </div>
            <p className="mt-3 flex items-center gap-2 text-caption text-paper/50">
              <ChartIcon className="h-4 w-4" />
              اعداد بالا نمونه آموزشی است، نه توصیه مالی.
            </p>
          </div>
        </div>
      </section>

      {/* PRICING TEASER */}
      <section aria-labelledby="landing-pricing" className="mt-12 space-y-6">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="h-6 w-1 rounded-full bg-mint-500" />
          <div>
            <p className="eyebrow">پلن‌ها</p>
            <h2 id="landing-pricing" className="section-heading mt-1 text-2xl sm:text-3xl">
              رایگان شروع کنید، حرفه‌ای ادامه دهید
            </h2>
          </div>
          <span aria-hidden="true" className="ms-auto text-2xl font-black italic text-line-strong">04</span>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <article className="rounded-2xl border border-line bg-paper p-6 shadow-card">
            <h3 className="text-lg font-black text-ink">رایگان</h3>
            <p className="mt-1 text-xs text-muted">برای آشنایی و تست موتور</p>
            <p className="mt-3 text-3xl font-black text-ink">رایگان</p>
            <ul className="mt-4 space-y-2 text-body text-muted">
              {["۲۰ پیش‌بینی در ماه", "۵ پیش‌بینی در روز", "حداکثر ۱۰۰۰ کندل", "۲ اجرای هم‌زمان", "همه تحلیل‌ها و هر دو روش ML/DL"].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <CheckIcon className="h-4 w-4 shrink-0 text-mint-600" />
                  {t}
                </li>
              ))}
            </ul>
            <Link href="/register" className="btn-secondary mt-5 w-full">فعال‌سازی رایگان</Link>
          </article>
          <article className="relative rounded-2xl border-2 border-mint-500 bg-paper p-6 shadow-card">
            <span className="absolute -top-3 start-5 rounded-full bg-mint-500 px-3 py-1 text-caption font-black text-white">پیشنهاد سیگنالو</span>
            <h3 className="text-lg font-black text-ink">حرفه‌ای</h3>
            <p className="mt-1 text-xs text-muted">برای تریدرهای فعال روزانه</p>
            <p className="mt-3 text-3xl font-black text-ink">
              ۱۹۰٬۰۰۰ <span className="text-sm font-semibold text-muted">تومان / ماه</span>
            </p>
            <ul className="mt-4 space-y-2 text-body text-muted">
              {["۵۰۰ پیش‌بینی در ماه", "۵۰ پیش‌بینی در روز", "حداکثر ۵۰۰۰ کندل", "۵ اجرای هم‌زمان", "اولویت صف + پرداخت امن زرین‌پال"].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <CheckIcon className="h-4 w-4 shrink-0 text-mint-600" />
                  {t}
                </li>
              ))}
            </ul>
            <Link href="/pricing" className="btn-primary mt-5 w-full">مقایسه و خرید</Link>
          </article>
        </div>
      </section>

      {/* FAQ */}
      <section aria-labelledby="landing-faq" className="mt-12 space-y-4">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="h-6 w-1 rounded-full bg-mint-500" />
          <div>
            <p className="eyebrow">سؤال‌های پرتکرار</p>
            <h2 id="landing-faq" className="section-heading mt-1 text-2xl sm:text-3xl">
              قبل از شروع بدانید
            </h2>
          </div>
        </div>
        <div className="space-y-3">
          {faqs.map((f) => (
            <details key={f.q} className="group rounded-2xl border border-line bg-paper px-5 py-4 shadow-card">
              <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm font-black text-ink marker:hidden [&::-webkit-details-marker]:hidden">
                <span className="flex w-full items-center justify-between gap-3">
                  {f.q}
                  <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line text-muted group-open:rotate-45 group-open:border-mint-500 group-open:text-mint-700">+</span>
                </span>
              </summary>
              <p className="mt-2 text-body leading-7 text-muted">{f.a}</p>
            </details>
          ))}
        </div>
        <Link href="/faq" className="link-quiet inline-flex min-h-11 items-center gap-1.5 text-sm">
          همه سؤال‌ها
          <ArrowLeftIcon className="h-4 w-4" />
        </Link>
      </section>

      {/* BLOG / SEO TEXT */}
      <section aria-labelledby="landing-seo" className="mt-12 space-y-4 rounded-panel border border-line bg-paper p-6 shadow-card sm:p-8">
        <div className="flex items-center gap-3">
          <LayersIcon className="h-5 w-5 text-mint-700" />
          <h2 id="landing-seo" className="section-heading text-xl">
            سیگنالو برای چه کسانی است؟
          </h2>
        </div>
        <div className="grid gap-4 text-body leading-8 text-muted md:grid-cols-2">
          <p>
            اگر در بازار ارز دیجیتال، فارکس یا سهام فعالیت می‌کنید و از تصمیم‌گیری بر اساس حدس و شایعه خسته شده‌اید، سیگنالو برای شماست. موتور تحلیل ما داده‌های تکنیکال (اندیکاتورها، سطوح، الگوها) را با زمینه بنیادی و خروجی مدل‌های یادگیری ماشین ترکیب می‌کند تا به‌جای یک «پیش‌گویی»، یک «گزارش قابل راستی‌آزمایی» بگیرید: هر عدد، یک دلیل و هر مدل، یک معیار کیفیت دارد.
          </p>
          <p>
            مبتدی‌ها می‌توانند با استراتژی‌های آماده شروع کنند و حرفه‌ای‌ها با تنظیم دستی تحلیل‌ها، روش (ML/DL)، تایم‌فریم و تعداد کندل، کنترل کامل داشته باشند. همه گزارش‌ها شامل هشدارهای شفاف (مثلاً نبود داده خبری)، جدول مدل‌ها با R² و دقت جهت، نمودار تعاملی با لایه‌های قابل تنظیم و داده خام JSON است. ثبت‌نام کمتر از یک دقیقه طول می‌کشد و پلن رایگان بدون نیاز به کارت بانکی فعال می‌شود.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {["پیش‌بینی قیمت بیت‌کوین", "سیگنال فارکس", "تحلیل تکنیکال سهام", "مدیریت ریسک در ترید", "الگوی کندلی", "آموزش ترید با هوش مصنوعی"].map((tag) => (
            <Link key={tag} href="/blog" className="inline-flex min-h-11 items-center rounded-full border border-line bg-canvas/60 px-3 py-1.5 text-caption font-semibold text-muted hover:text-ink">
              {tag}
            </Link>
          ))}
        </div>
      </section>

      {/* FINAL CTA */}
      <section aria-labelledby="landing-cta" className="mt-8 overflow-hidden rounded-panel border border-mint-200 bg-mint-50 p-6 text-center shadow-card sm:p-10">
        <p className="eyebrow justify-center">شروع در کمتر از یک دقیقه</p>
        <h2 id="landing-cta" className="mx-auto mt-2 max-w-xl text-2xl font-black leading-snug text-ink sm:text-3xl">
          اولین تحلیل هوشمند خود را همین امروز بسازید
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-8 text-muted">
          ثبت‌نام کنید، وارد داشبورد شوید و با پلن رایگان (۲۰ پیش‌بینی ماهانه) موتور را تست کنید.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <Link href="/register" className="btn-primary">
            ساخت حساب رایگان
            <ArrowLeftIcon className="h-4 w-4" />
          </Link>
          <Link href="/blog" className="btn-secondary">
            خواندن بلاگ آموزشی
          </Link>
        </div>
      </section>
    </>
  );
}
