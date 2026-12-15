import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeftIcon,
  CheckIcon,
  ClockIcon,
  ShieldCheckIcon,
} from "@/components/ui/icons";

export const metadata: Metadata = {
  title: "تماس با سیگنالو — پشتیبانی و راه‌های ارتباطی",
  description:
    "با تیم سیگنالو در ارتباط باشید: ایمیل پشتیبانی support@signalo.local با پاسخ‌گویی معمولاً زیر ۲۴ ساعت کاری (شنبه تا چهارشنبه). قبل از پیام، سؤالات متداول و بلاگ را ببینید.",
  keywords: ["تماس با سیگنالو", "پشتیبانی سیگنالو", "ایمیل پشتیبانی"],
  alternates: { canonical: "/contact" },
  openGraph: {
    type: "website",
    locale: "fa_IR",
    url: "/contact",
    siteName: "سیگنالو",
    title: "تماس با سیگنالو",
    description: "پشتیبانی ایمیلی با پاسخ‌گویی معمولاً زیر ۲۴ ساعت کاری.",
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
          "@type": "ContactPage",
          name: "تماس با سیگنالو",
          about: {
            "@type": "Organization",
            name: "سیگنالو",
            email: "support@signalo.local",
            contactPoint: {
              "@type": "ContactPoint",
              email: "support@signalo.local",
              contactType: "customer support",
              availableLanguage: "fa",
            },
          },
        }),
      }}
    />
  );
}

const checklist = [
  "صفحه سؤالات متداول را خوانده‌ام — بیشتر سؤال‌های سهمیه، پرداخت و حساب همان‌جا جواب داده شده است.",
  "اگر مشکل فنی است، ایمیل ثبت‌نامی حساب، شرح دقیق مشکل و زمان وقوع آن را آماده کرده‌ام.",
  "اگر موضوع پرداخت است، شماره پیگیری زرین‌پال را در متن پیام گذاشته‌ام.",
];

export default function ContactPage() {
  return (
    <>
      <JsonLd />
      <section
        aria-labelledby="contact-hero"
        className="relative overflow-hidden rounded-[2rem] border border-line bg-paper p-6 shadow-card sm:p-8 lg:p-10"
      >
        <div className="relative max-w-3xl">
          <p className="eyebrow">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-mint-500"
            />
            تماس با ما
          </p>
          <h1
            id="contact-hero"
            className="mt-3 text-3xl font-black leading-[1.4] tracking-tight text-ink sm:text-4xl"
          >
            خوشحال می‌شویم از شما بشنویم
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-8 text-muted sm:text-[15px] sm:leading-9">
            پشتیبانی سیگنالو ایمیلی است: کافی است به آدرس زیر پیام دهید. برای
            اینکه سریع‌تر به نتیجه برسید، اول چک‌لیست «قبل از پیام» همین صفحه
            را مرور کنید.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <a
              href="mailto:support@signalo.local?subject=%D9%BE%D8%B4%D8%AA%DB%8C%D8%A8%D8%A7%D9%86%DB%8C%20%D8%B3%DB%8C%DA%AF%D9%86%D8%A7%D9%84%D9%88"
              className="btn-primary"
            >
              ارسال ایمیل به پشتیبانی
              <ArrowLeftIcon className="h-4 w-4" />
            </a>
            <Link href="/faq" className="btn-secondary">
              سؤالات متداول
            </Link>
          </div>
        </div>
      </section>

      <section aria-labelledby="contact-channels" className="mt-8">
        <h2 id="contact-channels" className="sr-only">
          راه‌های ارتباطی
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          <article className="flex flex-col rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8">
            <h3 className="text-lg font-black text-ink">ایمیل پشتیبانی</h3>
            <p className="mt-1 text-xs leading-6 text-muted">
              تنها کانال رسمی ارتباط با تیم سیگنالو
            </p>
            <p
              dir="ltr"
              className="mt-4 rounded-xl border border-line bg-canvas/60 px-4 py-3 text-center text-base font-bold tracking-wide text-ink"
            >
              support@signalo.local
            </p>
            <p className="mt-3 flex items-start gap-2 text-[13px] leading-7 text-muted">
              <ClockIcon className="mt-1 h-4 w-4 shrink-0 text-mint-700" />
              معمولاً زیر ۲۴ ساعت کاری پاسخ می‌دهیم؛ روزهای کاری ما شنبه تا
              چهارشنبه است.
            </p>
            <a
              href="mailto:support@signalo.local?subject=%D9%BE%D8%B4%D8%AA%DB%8C%D8%A8%D8%A7%D9%86%DB%8C%20%D8%B3%DB%8C%DA%AF%D9%86%D8%A7%D9%84%D9%88"
              className="btn-primary mt-5 w-full"
            >
              باز کردن برنامه ایمیل
              <ArrowLeftIcon className="h-4 w-4" />
            </a>
          </article>

          <article className="flex flex-col rounded-[1.75rem] border border-line bg-paper p-6 shadow-card sm:p-8">
            <h3 className="text-lg font-black text-ink">پاسخ‌های فوری</h3>
            <p className="mt-1 text-xs leading-6 text-muted">
              بدون انتظار برای پاسخ‌گویی
            </p>
            <ul className="mt-4 space-y-2.5 text-[13px] leading-7 text-muted">
              {[
                "سهمیه‌ها، قیمت و پرداخت: صفحه سؤالات متداول",
                "آموزش خواندن گزارش و مفاهیم بازار: بلاگ سیگنالو",
                "شرایط استفاده و حریم خصوصی: صفحات حقوقی سایت",
              ].map((t) => (
                <li key={t} className="flex items-start gap-2">
                  <CheckIcon className="mt-1.5 h-4 w-4 shrink-0 text-mint-600" />
                  {t}
                </li>
              ))}
            </ul>
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              <Link href="/faq" className="btn-secondary w-full">
                سؤالات متداول
              </Link>
              <Link href="/blog" className="btn-secondary w-full">
                بلاگ آموزشی
              </Link>
            </div>
          </article>
        </div>
      </section>

      <section
        aria-labelledby="contact-before"
        className="mt-10 rounded-[2rem] border border-line bg-paper p-6 shadow-card sm:p-8"
      >
        <h2 id="contact-before" className="section-heading text-2xl">
          قبل از پیام، این سه مورد را بررسی کنید
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-8 text-muted">
          رعایت این موارد باعث می‌شود پیام شما در همان پاسخ اول به نتیجه برسد و
          نیازی به رفت‌وبرگشت اضافه نباشد.
        </p>
        <ol className="mt-5 space-y-3">
          {checklist.map((item, i) => (
            <li
              key={item}
              className="flex items-start gap-3 rounded-2xl border border-line bg-canvas/40 p-4 text-[13px] leading-7 text-muted"
            >
              <span
                aria-hidden="true"
                className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-mint-500 text-xs font-black text-white"
              >
                {i + 1}
              </span>
              {item}
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/faq" className="btn-secondary">
            خواندن سؤالات متداول
          </Link>
          <Link href="/blog" className="btn-secondary">
            جست‌وجو در بلاگ
          </Link>
        </div>
      </section>

      <section
        aria-label="دسترسی و نکات امنیتی"
        className="mt-8 grid gap-4 sm:grid-cols-2"
      >
        <div className="rounded-2xl border border-line bg-paper p-5 shadow-card">
          <p className="flex items-center gap-2 text-sm font-black text-ink">
            <ClockIcon className="h-5 w-5 text-mint-700" />
            ساعات پاسخ‌گویی
          </p>
          <p className="mt-2 text-[13px] leading-7 text-muted">
            شنبه تا چهارشنبه، معمولاً زیر ۲۴ ساعت کاری. پیام‌هایی که پنجشنبه،
            جمعه یا ایام تعطیل می‌رسند، در اولین روز کاری بعد بررسی می‌شوند.
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-paper p-5 shadow-card">
          <p className="flex items-center gap-2 text-sm font-black text-ink">
            <ShieldCheckIcon className="h-5 w-5 text-mint-700" />
            مراقب کلاهبرداری باشید
          </p>
          <p className="mt-2 text-[13px] leading-7 text-muted">
            تیم سیگنالو هرگز رمز عبور، کد تایید یا اطلاعات بانکی شما را
            نمی‌خواهد. فقط به ایمیل رسمی بالا اعتماد کنید و به پیام‌های مشکوک
            پاسخ ندهید.
          </p>
        </div>
      </section>

      <section
        aria-labelledby="contact-cta"
        className="mt-8 rounded-[2rem] border border-mint-200 bg-mint-50 p-6 text-center shadow-card sm:p-10"
      >
        <h2
          id="contact-cta"
          className="mx-auto max-w-xl text-2xl font-black leading-snug text-ink"
        >
          آماده‌اید؟ پیامتان را بفرستید
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-8 text-muted">
          موضوع ایمیل را شفاف بنویسید (مثلاً «مشکل ورود» یا «پیگیری پرداخت») و
          جزئیات لازم را همان اول بفرستید تا سریع‌تر کمک کنیم.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <a
            href="mailto:support@signalo.local?subject=%D9%BE%D8%B4%D8%AA%DB%8C%D8%A8%D8%A7%D9%86%DB%8C%20%D8%B3%DB%8C%DA%AF%D9%86%D8%A7%D9%84%D9%88"
            className="btn-primary"
          >
            support@signalo.local
            <ArrowLeftIcon className="h-4 w-4" />
          </a>
          <Link href="/pricing" className="btn-secondary">
            دیدن پلن‌ها
          </Link>
        </div>
      </section>
    </>
  );
}
