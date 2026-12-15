export interface BlogTag {
  slug: string;
  name: string;
}

export interface BlogPost {
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  publishedAt: string;
  tags: BlogTag[];
}

/**
 * Static fallback mirroring the DB seed (apps/api/prisma/seed.sql) so the
 * public blog stays coherent when the API is unreachable (build, outage).
 */
export const blogPosts: BlogPost[] = [
  {
    slug: "welcome-to-signalo",
    title: "به سیگنالو خوش آمدید",
    excerpt: "معرفی پلتفرم تحلیل و پیش‌بینی بازار سیگنالو.",
    content:
      "سیگنالو تحلیل تکنیکال، بنیادی و مدل‌های یادگیری ماشین را کنار هم می‌گذارد.\n\nدر این بلاگ مقالات آموزشی و تحلیل‌های بازار منتشر می‌شوند.",
    publishedAt: "2026-11-01",
    tags: [{ slug: "getting-started", name: "شروع کار" }],
  },
  {
    slug: "reading-candlesticks",
    title: "خواندن الگوهای کندلی",
    excerpt: "چگونه الگوهای کندلی را در تحلیل بازار تشخیص دهیم.",
    content:
      "الگوهای کندلی نشانه‌هایی از احساسات بازار هستند.\n\nدر سیگنالو این الگوها به صورت خودکار شناسایی می‌شوند.",
    publishedAt: "2026-11-10",
    tags: [{ slug: "market-analysis", name: "تحلیل بازار" }],
  },
];

export function getBlogPost(slug: string): BlogPost | undefined {
  return blogPosts.find((post) => post.slug === slug);
}
