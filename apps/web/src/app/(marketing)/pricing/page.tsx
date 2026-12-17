import type { Metadata } from "next";
import Link from "next/link";
import { messages } from "@/lib/messages";
import { ArrowLeftIcon, CheckIcon, ShieldCheckIcon } from "@/components/ui/icons";

export const metadata: Metadata = {
  title: "قیمت‌گذاری سیگنالو — پلن رایگان و حرفه‌ای با پرداخت امن زرین‌پال",
  description:
    "مقایسه پلن‌های سیگنالو: رایگان (۲۰ پیش‌بینی ماهانه، ۵ روزانه، ۱۰۰۰ کندل) و حرفه‌ای (۵۰۰ ماهانه، ۵۰ روزانه، ۵۰۰۰ کندل، ۱۹۰ هزار تومان در ماه). فعال‌سازی آنی، پرداخت امن زرین‌پال، لغو آسان.",
  keywords: [
    "قیمت سیگنالو",
    "پلن رایگان تحلیل بازار",
    "اشتراک حرفه‌ای ترید",
    "خرید سیگنال ارز دیجیتال",
    "زرین‌پال",
  ],
  alternates: { canonical: "/pricing" },
  openGraph: {
    type: "website",
    locale: "fa_IR",
    url: "/pricing",
    siteName: "سیگنالو",
    title: "قیمت‌گذاری سیگنالو",
    description: "رایگان شروع کنید؛ حرفه‌ای با ۱۹۰ هزار تومان در ماه ادامه دهید.",
  },
  robots: { index: true, follow: true },
};

const rows: Array<{ label: string; free: string; pro: string }> = [
  { label: "قیمت ماهانه", free: "رایگان", pro: "۱۹۰٬۰۰۰ تومان" },
  { label: "پیش‌بینی ماهانه", free: "۲۰", pro: "۵۰۰" },
  { label: "پیش‌بینی روزانه", free: "۵", pro: "۵۰" },
  { label: "حداکثر کندل هر تحلیل", free: "۱٬۰۰۰", pro: "۵٬۰۰۰" },
  { label: "اجرای هم‌زمان", free: "۲", pro: "۵" },
  { label: "تحلیل‌های مجاز", free: "تکنیکال، بنیادی، کندل، اندیکاتور", pro: "تکنیکال، بنیادی، کندل، اندیکاتور" },
  { label: "روش‌های مجاز", free: "ML و DL", pro: "ML و DL" },
  { label: "استراتژی‌های آماده", free: "دارد", pro: "دارد (اولویت صف)" },
  { label: "نمودار تعاملی + JSON خام", free: "دارد", pro: "دارد" },
  { label: "پشتیبانی", free: "بلاگ و سؤالات متداول", pro: "اولویت‌دار" },
];

const faqs = [
  {
    q: "چگونه پلن رایگان را فعال کنم؟",
    a: "کافی است ثبت‌نام کنید؛ اشتراک رایگان به‌صورت خودکار فعال می‌شود و نیازی به کارت بانکی یا پرداخت نیست. از داشبورد می‌توانید مصرف روزانه/ماهانه را ببینید.",
  },
  {
    q: "پرداخت پلن حرفه‌ای چگونه انجام می‌شود؟",
    a: "با زدن دکمه خرید در صفحه پلن‌ها (داخل داشبورد) به درگاه امن زرین‌پال منتقل می‌شوید. پس از پرداخت موفق، اشتراک ۳۰ روزه فعال و شماره پیگیری نمایش داده می‌شود.",
  },
  {
    q: "اگر پرداخت ناموفق یا لغو شود چه می‌شود؟",
    a: "هیچ تغییری در پلن فعلی ایجاد نمی‌شود. اگر مبلغی کسر شده باشد، با شماره پیگیری زرین‌پال به پشتیبانی پیام دهید تا بررسی شود.",
  },
  {
    q: "آیا می‌توانم از حرفه‌ای به رایگان برگردم؟",
    a: "بله. پس از پایان دوره ۳۰ روزه، در صورت عدم تمدید، به‌صورت خودکار به پلن رایگان برمی‌گردید و داده‌ها و گزارش‌های قبلی حفظ می‌شوند.",
  },
  {
    q: "سهمیه‌ها چه زمانی ریست می‌شوند؟",
    a: "سهمیه روزانه هر روز و سهمیه ماهانه اول دوره اشتراک ریست می‌شود. زمان دقیق بازنشانی روزانه را در داشبورد (بخش مصرف و سهمیه) می‌بینید.",
  },
  {
    q: "آیا قیمت‌ها شامل مالیات است؟",
    a: "مبالغ نمایشی به تومان و نهایی درگاه است؛ هزینه اضافه‌ای در سیگنالو دریافت نمی‌شود.",
  },
];

function JsonLd() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Product",
          name: "اشتراک سیگنالو",
          description: "پیش‌بینی هوشمند بازار با تحلیل چندلایه و مدل‌های ML/DL",
          brand: { "@type": "Brand", name: "سیگنالو" },
          offers: [
            { "@type": "Offer", name: "رایگان", price: "0", priceCurrency: "IRT" },
            { "@type": "Offer", name: "حرفه‌ای ماهانه", price: "190000", priceCurrency: "IRT" },
          ],
        }),
      }}
    />
  );
}

export default function PricingPage() {
  return (
    <>
      <JsonLd />
      <section aria-labelledby="pricing-hero" className="relative overflow-hidden rounded-panel border border-line bg-paper p-6 shadow-card sm:p-8 lg:p-10">
        <div className="relative max-w-3xl">
          <p className="eyebrow">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-mint-500" />
            قیمت‌گذاری شفاف — بدون هزینه پنهان
          </p>
          <h1 id="pricing-hero" className="mt-3 text-3xl font-black leading-[1.4] tracking-tight text-ink sm:text-4xl">
            رایگان شروع کنید، وقتی جدی شدید حرفه‌ای شوید
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-8 text-muted sm:text-subtitle sm:leading-9">
            پلن رایگان برای آشنایی با موتور کافی است: ۲۰ پیش‌بینی در ماه، همه
            تحلیل‌ها و هر دو روش ML/DL. پلن حرفه‌ای برای تریدرهای فعال با ۵۰۰
            پیش‌بینی ماهانه، سقف کندل ۵ برابر و اجرای هم‌زمان بیشتر، فقط ۱۹۰
            هزار تومان در ماه.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link href="/register" className="btn-primary">
              فعال‌سازی رایگان
              <ArrowLeftIcon className="h-4 w-4" />
            </Link>
            <Link href="/features" className="btn-secondary">
              مقایسه قابلیت‌ها
            </Link>
          </div>
        </div>
      </section>

      {/* CARDS */}
      <section aria-labelledby="pricing-cards" className="mt-8">
        <h2 id="pricing-cards" className="sr-only">پلن‌ها</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <article className="flex flex-col rounded-card border border-line bg-paper p-6 shadow-card sm:p-8">
            <h3 className="text-lg font-black text-ink">رایگان</h3>
            <p className="mt-1 text-xs leading-6 text-muted">برای تست موتور و تحلیل‌های گاه‌به‌گاه</p>
            <p className="mt-4 flex items-end gap-2">
              <span className="text-4xl font-black text-ink">رایگان</span>
              <span className="pb-1.5 text-xs text-muted">برای همیشه</span>
            </p>
            <ul className="mt-5 space-y-2.5 text-body leading-7 text-muted">
              {["۲۰ پیش‌بینی در ماه + ۵ در روز", "حداکثر ۱٬۰۰۰ کندل در هر تحلیل", "۲ اجرای هم‌زمان", "همه تحلیل‌ها: تکنیکال، بنیادی، کندل، اندیکاتور", "هر دو روش ML و DL + استراتژی‌های آماده", "نمودار تعاملی و JSON خام"].map((t) => (
                <li key={t} className="flex items-start gap-2">
                  <CheckIcon className="mt-1.5 h-4 w-4 shrink-0 text-mint-600" />
                  {t}
                </li>
              ))}
            </ul>
            <Link href="/register" className="btn-secondary mt-6 w-full">شروع رایگان</Link>
            <p className="mt-2 text-center text-caption text-muted">بدون نیاز به کارت بانکی</p>
          </article>

          <article className="relative flex flex-col rounded-card border-2 border-mint-500 bg-paper p-6 shadow-card sm:p-8">
            <span className="absolute -top-3.5 start-6 rounded-full bg-mint-500 px-3.5 py-1 text-caption font-black text-white shadow">
              پیشنهاد سیگنالو
            </span>
            <h3 className="text-lg font-black text-ink">حرفه‌ای</h3>
            <p className="mt-1 text-xs leading-6 text-muted">برای تریدرهای فعال روزانه و تیم‌ها</p>
            <p className="mt-4 flex items-end gap-2">
              <span className="text-4xl font-black text-ink">۱۹۰٬۰۰۰</span>
              <span className="pb-1.5 text-xs text-muted">تومان / ماه (۳۰ روزه)</span>
            </p>
            <ul className="mt-5 space-y-2.5 text-body leading-7 text-muted">
              {["۵۰۰ پیش‌بینی در ماه + ۵۰ در روز", "حداکثر ۵٬۰۰۰ کندل در هر تحلیل", "۵ اجرای هم‌زمان + اولویت صف", "همه تحلیل‌ها و هر دو روش بدون محدودیت", "استراتژی‌های آماده + ستاپ و سفارش ورود", "پرداخت امن زرین‌پال + پشتیبانی اولویت‌دار"].map((t) => (
                <li key={t} className="flex items-start gap-2">
                  <CheckIcon className="mt-1.5 h-4 w-4 shrink-0 text-mint-600" />
                  {t}
                </li>
              ))}
            </ul>
            <Link href="/register" className="btn-primary mt-6 w-full">
              خرید پلن حرفه‌ای
              <ArrowLeftIcon className="h-4 w-4" />
            </Link>
            <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-caption text-muted">
              <ShieldCheckIcon className="h-3.5 w-3.5 text-mint-700" />
              پرداخت امن از طریق زرین‌پال — تمدید ۳۰ روزه
            </p>
          </article>
        </div>
      </section>

      {/* TABLE */}
      <section aria-labelledby="pricing-table" className="mt-10 space-y-4">
        <h2 id="pricing-table" className="section-heading text-2xl">مقایسه دقیق پلن‌ها</h2>
        <div
          className="overflow-x-auto rounded-2xl border border-line bg-paper shadow-card focus-visible:outline-2 focus-visible:outline-offset-2"
          role="region"
          aria-label={messages.pricingComparisonTableLabel}
          tabIndex={0}
        >
          <table className="w-full min-w-[42rem] border-collapse text-start text-body">
            <caption className="sr-only">جدول مقایسه پلن رایگان و حرفه‌ای</caption>
            <thead>
              <tr className="border-b border-line bg-canvas/60">
                <th scope="col" className="px-4 py-3 text-xs font-black text-ink">قابلیت</th>
                <th scope="col" className="px-4 py-3 text-xs font-black text-ink">رایگان</th>
                <th scope="col" className="px-4 py-3 text-xs font-black text-mint-800">حرفه‌ای ★</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.label} className={i % 2 === 0 ? "bg-paper" : "bg-canvas/40"}>
                  <th scope="row" className="px-4 py-3 font-bold text-ink-soft">{r.label}</th>
                  <td className="px-4 py-3 text-muted">{r.free}</td>
                  <td className="px-4 py-3 font-semibold text-ink">{r.pro}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs leading-6 text-muted">
          سهمیه‌ها از پنل «پلن‌ها» داخل داشبورد هم قابل مشاهده و خرید است. تغییر سهمیه پلن‌ها فوراً روی اشتراک فعال اعمال می‌شود ولی دوره فعلی بازنشانی نمی‌شود.
        </p>
      </section>

      {/* GUARANTEES */}
      <section aria-label="تضمین‌ها" className="mt-8 grid gap-4 sm:grid-cols-3">
        {[
          { t: "بدون هزینه پنهان", d: "قیمت نهایی همان است که در درگاه می‌بینید؛ کارمزد اضافه‌ای در سیگنالو نیست." },
          { t: "لغو آسان", d: "هر وقت بخواهید تمدید نکنید؛ به‌صورت خودکار به رایگان برمی‌گردید و داده‌ها حفظ می‌شود." },
          { t: "پرداخت امن", d: "درگاه زرین‌پال با شماره پیگیری رسمی؛ در صورت مغایرت، پشتیبانی بررسی می‌کند." },
        ].map((g) => (
          <div key={g.t} className="rounded-2xl border border-line bg-paper p-5 shadow-card">
            <p className="flex items-center gap-2 text-sm font-black text-ink">
              <ShieldCheckIcon className="h-5 w-5 text-mint-700" />
              {g.t}
            </p>
            <p className="mt-2 text-body leading-7 text-muted">{g.d}</p>
          </div>
        ))}
      </section>

      {/* FAQ */}
      <section aria-labelledby="pricing-faq" className="mt-10 space-y-3">
        <h2 id="pricing-faq" className="section-heading text-2xl">سؤال‌های پرتکرار خرید</h2>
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
      <section aria-labelledby="pricing-cta" className="mt-8 rounded-panel border border-mint-200 bg-mint-50 p-6 text-center shadow-card sm:p-10">
        <h2 id="pricing-cta" className="mx-auto max-w-xl text-2xl font-black leading-snug text-ink">
          هنوز مطمئن نیستید؟ با رایگان شروع کنید
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-8 text-muted">
          ۲۰ پیش‌بینی ماهانه کافی است تا کیفیت موتور را بسنجید؛ هر وقت به سقف خوردید، ارتقا فقط یک کلیک است.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <Link href="/register" className="btn-primary">
            ساخت حساب رایگان
            <ArrowLeftIcon className="h-4 w-4" />
          </Link>
          <Link href="/faq" className="btn-secondary">سؤال‌های متداول</Link>
        </div>
      </section>
    </>
  );
}
