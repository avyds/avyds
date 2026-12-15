import type { MetadataRoute } from "next";
import { fallbackBlogList, fetchBlogListServer } from "@/lib/blog-api";

const STATIC_ROUTES = [
  "/",
  "/features",
  "/pricing",
  "/about",
  "/blog",
  "/faq",
  "/contact",
  "/terms",
  "/privacy",
];

function siteBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL ??
    process.env.WEB_PUBLIC_URL ??
    "http://localhost:3000"
  ).replace(/\/+$/, "");
}

// Revalidated hourly so new posts appear without a rebuild.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = siteBaseUrl();
  let slugs: string[];

  try {
    const list = await fetchBlogListServer({ limit: 50, offset: 0 });

    slugs = list.posts.map((post) => post.slug);
  } catch {
    slugs = fallbackBlogList().posts.map((post) => post.slug);
  }

  return [
    ...STATIC_ROUTES.map(
      (route): MetadataRoute.Sitemap[number] => ({
        url: `${baseUrl}${route}`,
        changeFrequency: "weekly",
      }),
    ),
    ...slugs.map(
      (slug): MetadataRoute.Sitemap[number] => ({
        url: `${baseUrl}/blog/${encodeURIComponent(slug)}`,
        changeFrequency: "weekly",
      }),
    ),
  ];
}
