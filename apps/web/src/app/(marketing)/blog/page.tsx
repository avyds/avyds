import type { Metadata } from "next";
import Link from "next/link";
import { BlogList } from "@/components/blog/blog-list";
import { BLOG_PAGE_SIZE, parsePage } from "@/lib/blog-query";
import {
  fallbackBlogList,
  fallbackBlogTags,
  fetchBlogListServer,
  fetchBlogTagsServer,
} from "@/lib/blog-api";

export const metadata: Metadata = {
  title: "بلاگ سیگنالو — آموزش تحلیل بازار، کندل‌شناسی و ترید با هوش مصنوعی",
  description:
    "مقالات آموزشی سیگنالو: خواندن الگوهای کندلی، تحلیل تکنیکال و بنیادی، مدیریت ریسک، کار با مدل‌های ML/DL و آموزش استفاده از گزارش‌های پیش‌بینی برای کریپتو، فارکس و سهام.",
  keywords: [
    "آموزش تحلیل تکنیکال",
    "الگوی کندلی",
    "آموزش ترید",
    "مدیریت ریسک",
    "پیش‌بینی با هوش مصنوعی",
    "بلاگ سیگنالو",
  ],
  alternates: { canonical: "/blog" },
  openGraph: {
    type: "website",
    locale: "fa_IR",
    url: "/blog",
    siteName: "سیگنالو",
    title: "بلاگ سیگنالو",
    description: "آموزش تحلیل بازار و کار با گزارش‌های هوشمند سیگنالو.",
  },
  robots: { index: true, follow: true },
};

interface BlogSearchParams {
  q?: string | string[];
  tag?: string | string[];
  page?: string | string[];
}

// Driven by request-time searchParams (q/tag/page) — never statically prerendered.
export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }

  return value;
}

const topics = [
  { title: "شروع کار با سیگنالو", body: "ساخت حساب، اولین پیش‌بینی، خواندن کارت سیگنال و نمودار در ۱۰ دقیقه." },
  { title: "کندل‌شناسی کاربردی", body: "الگوهای بازگشتی و ادامه‌دهنده که موتور به‌صورت خودکار تشخیص می‌دهد." },
  { title: "مدیریت ریسک", body: "حد ضرر، اهداف پلکانی، ریسک‌به‌ریوارد و اهرم؛ بدون شعار، با عدد." },
  { title: "مدل‌های ML/DL", body: "R²، MAE و دقت جهت یعنی چه و چگونه جدول مدل‌ها را بخوانید." },
];

export default async function BlogPage({
  searchParams,
}: {
  searchParams: Promise<BlogSearchParams>;
}) {
  const params = await searchParams;
  const q = first(params.q)?.trim() || undefined;
  const tag = first(params.tag)?.trim() || undefined;
  const page = parsePage(first(params.page));

  let posts = fallbackBlogList().posts;
  let total = posts.length;
  let tags = fallbackBlogTags();
  let loadError = false;

  try {
    const [list, tagList] = await Promise.all([
      fetchBlogListServer({
        limit: BLOG_PAGE_SIZE,
        offset: (page - 1) * BLOG_PAGE_SIZE,
        tag,
        q,
      }),
      fetchBlogTagsServer(),
    ]);

    posts = list.posts;
    total = list.total;
    tags = tagList;
  } catch {
    loadError = true;
  }

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Blog",
    name: "بلاگ سیگنالو",
    description: "آموزش تحلیل بازار و کار با گزارش‌های هوشمند سیگنالو",
    blogPost: posts.slice(0, 10).map((p) => ({
      "@type": "BlogPosting",
      headline: p.title,
      description: p.excerpt ?? undefined,
      datePublished: p.publishedAt ?? undefined,
      url: `/blog/${p.slug}`,
    })),
  };

  return (
    <div className="space-y-8">
      <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>
      <BlogList
        initialPosts={posts}
        initialTotal={total}
        initialTags={tags}
        searchParams={{
          ...(q ? { q } : {}),
          ...(tag ? { tag } : {}),
          page: String(page),
        }}
        loadError={loadError}
      />

      <section
        aria-labelledby="blog-topics"
        className="rounded-[2rem] border border-line bg-paper p-6 shadow-card sm:p-8"
      >
        <h2 id="blog-topics" className="section-heading text-xl">
          در بلاگ سیگنالو چه می‌خوانید؟
        </h2>
        <p className="mt-2 max-w-3xl text-[13px] leading-8 text-muted">
          محتوای بلاگ کوتاه، کاربردی و قابل اجراست: هر مقاله یک مهارت را
          آموزش می‌دهد که بلافاصله در داشبورد می‌توانید تست کنید. به‌زودی
          تحلیل‌های هفتگی بازار، آموزش استراتژی‌ها و case studyهای واقعی هم
          منتشر می‌شود.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {topics.map((t) => (
            <div key={t.title} className="rounded-2xl border border-line bg-canvas/50 p-4">
              <p className="text-sm font-black text-ink">{t.title}</p>
              <p className="mt-1 text-xs leading-6 text-muted">{t.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="blog-cta"
        className="rounded-[2rem] border border-mint-200 bg-mint-50 p-6 text-center shadow-card sm:p-8"
      >
        <h2 id="blog-cta" className="text-xl font-black text-ink">
          خواندید؟ حالا اجرا کنید
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-[13px] leading-7 text-muted">
          هر الگویی که در بلاگ یاد گرفتید را می‌توانید در اولین پیش‌بینی رایگان تست کنید.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <Link href="/register" className="btn-primary">
            شروع رایگان
          </Link>
          <Link href="/features" className="btn-secondary">
            دیدن قابلیت‌ها
          </Link>
        </div>
      </section>
    </div>
  );
}
