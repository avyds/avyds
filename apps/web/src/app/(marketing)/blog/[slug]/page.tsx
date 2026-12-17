import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  fallbackBlogList,
  fallbackBlogPost,
  fetchBlogListServer,
  fetchBlogPostServer,
} from "@/lib/blog-api";
import { formatBlogDate } from "@/lib/blog-query";
import type { BlogPostListItem, BlogPostView } from "@/lib/blog-contracts";
import { blogPosts } from "@/lib/blog-data";
import { blogMessages } from "@/lib/blog-messages";
import { extractBlogToc } from "@/lib/blog-toc";
import { BlogMarkdown } from "@/components/blog/blog-markdown";
import { BlogToc } from "@/components/blog/blog-toc";

const RELATED_POSTS_LIMIT = 3;

export function generateStaticParams(): Array<{ slug: string }> {
  return blogPosts.map((post) => ({ slug: post.slug }));
}

async function loadPost(slug: string): Promise<BlogPostView | null> {
  try {
    return await fetchBlogPostServer(slug);
  } catch {
    return fallbackBlogPost(slug);
  }
}

async function loadRelated(post: BlogPostView): Promise<BlogPostListItem[]> {
  const tagSlugs = post.tags.map((tag) => tag.slug);

  if (tagSlugs.length === 0) {
    return [];
  }

  const matchesAnyTag = (candidates: BlogPostListItem[]): BlogPostListItem[] =>
    candidates
      .filter(
        (candidate) =>
          candidate.slug !== post.slug &&
          candidate.tags.some((tag) => tagSlugs.includes(tag.slug)),
      )
      .slice(0, RELATED_POSTS_LIMIT);

  try {
    // Prefer the server-side tag filter for the first tag, then keep any
    // post sharing at least one tag with the current post.
    const list = await fetchBlogListServer({
      limit: 10,
      offset: 0,
      tag: tagSlugs[0],
    });
    const filtered = matchesAnyTag(list.posts);

    if (filtered.length > 0) {
      return filtered;
    }

    const unfiltered = await fetchBlogListServer({ limit: 20, offset: 0 });

    return matchesAnyTag(unfiltered.posts);
  } catch {
    return matchesAnyTag(fallbackBlogList().posts);
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const post = await loadPost(slug);

  if (!post) {
    return { title: blogMessages.blogTitle };
  }

  return {
    title: post.seoTitle || post.title,
    description: post.seoDescription || post.excerpt || undefined,
  };
}

export default async function BlogPostPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const post = await loadPost(slug);

  if (!post) {
    notFound();
  }

  const related = await loadRelated(post);
  const toc = extractBlogToc(post.content);
  const publishedLabel = post.publishedAt
    ? formatBlogDate(post.publishedAt)
    : "";

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.seoDescription || post.excerpt || undefined,
    datePublished: post.publishedAt || undefined,
    dateModified: post.updatedAt,
    author: post.authorName
      ? { "@type": "Person", name: post.authorName }
      : undefined,
    image: post.coverImageUrl || undefined,
  };

  return (
    <article className="space-y-6">
      <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>
      <Link
        href="/blog"
        className="inline-flex min-h-11 items-center text-sm font-semibold text-muted hover:text-ink"
      >
        {`← ${blogMessages.blogBackToBlog}`}
      </Link>

      <header className="space-y-3">
        <h1 className="text-3xl font-black tracking-tight text-ink">
          {post.title}
        </h1>
        {post.excerpt ? (
          <p className="max-w-2xl text-sm leading-8 text-muted">{post.excerpt}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
          {publishedLabel ? (
            <time dateTime={post.publishedAt ?? undefined}>
              {publishedLabel}
            </time>
          ) : null}
          {post.authorName ? <span>{post.authorName}</span> : null}
        </div>
      </header>

      {post.coverImageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={post.coverImageUrl}
          alt={post.title}
          className="w-full rounded-2xl border border-line object-cover shadow-card"
        />
      ) : null}

      <BlogToc entries={toc} />

      <BlogMarkdown
        content={post.content}
        headingIds={toc.map((entry) => entry.id)}
      />

      {post.tags.length > 0 ? (
        <div className="space-y-2">
          <h2 className="text-sm font-bold text-ink">{blogMessages.blogTagsLabel}</h2>
          <div className="flex flex-wrap gap-2">
            {post.tags.map((tag) => (
              <Link
                key={tag.slug}
                href={`/blog/tag/${encodeURIComponent(tag.slug)}`}
                className="inline-flex min-h-11 items-center rounded-full border border-line bg-paper px-3.5 py-1.5 text-xs font-semibold text-muted hover:text-ink"
              >
                {tag.name}
              </Link>
            ))}
          </div>
        </div>
      ) : null}

      {related.length > 0 ? (
        <section aria-labelledby="related-posts" className="space-y-4">
          <h2
            id="related-posts"
            className="text-xl font-black tracking-tight text-ink"
          >
            {blogMessages.blogRelatedTitle}
          </h2>
          <ul className="space-y-4">
            {related.map((item) => (
              <li
                key={item.slug}
                className="rounded-2xl border border-line bg-paper p-5 shadow-card"
              >
                <h3 className="text-base font-bold text-ink">
                  <Link
                    href={`/blog/${item.slug}`}
                    className="inline-flex min-h-11 items-center hover:text-mint-700"
                  >
                    {item.title}
                  </Link>
                </h3>
                {item.excerpt ? (
                  <p className="mt-2 text-sm leading-7 text-muted">
                    {item.excerpt}
                  </p>
                ) : null}
                <Link
                  href={`/blog/${item.slug}`}
                  className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-mint-700 hover:underline"
                >
                  {blogMessages.blogReadMore}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  );
}
