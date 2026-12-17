import { fallbackBlogList, fetchBlogListServer } from "@/lib/blog-api";
import type { BlogPostListItem } from "@/lib/blog-contracts";
import { blogMessages } from "@/lib/blog-messages";

export const revalidate = 60;

function siteBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? process.env.WEB_PUBLIC_URL ?? "http://localhost:3000").replace(
    /\/+$/,
    "",
  );
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toRssItem(baseUrl: string, post: BlogPostListItem): string {
  const url = `${baseUrl}/blog/${encodeURIComponent(post.slug)}`;
  const pubDate = post.publishedAt
    ? new Date(post.publishedAt).toUTCString()
    : new Date(post.createdAt).toUTCString();

  return [
    "    <item>",
    `      <title>${escapeXml(post.title)}</title>`,
    `      <link>${escapeXml(url)}</link>`,
    `      <guid>${escapeXml(url)}</guid>`,
    `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
    post.excerpt
      ? `      <description>${escapeXml(post.excerpt)}</description>`
      : "",
    "    </item>",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function GET(): Promise<Response> {
  let posts: BlogPostListItem[];

  try {
    posts = (await fetchBlogListServer({ limit: 50, offset: 0 })).posts;
  } catch {
    posts = fallbackBlogList().posts;
  }

  const baseUrl = siteBaseUrl();
  const items = posts.map((post) => toRssItem(baseUrl, post)).join("\n");

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    "  <channel>",
    `    <title>${escapeXml(blogMessages.rssTitle)}</title>`,
    `    <link>${escapeXml(`${baseUrl}/blog`)}</link>`,
    `    <description>${escapeXml(blogMessages.blogLead)}</description>`,
    items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");

  return new Response(xml, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8" },
  });
}
